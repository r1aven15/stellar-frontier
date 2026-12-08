/* ============================================================
   Stellar Frontier: Exodus — орбитальный вид планеты
   Своя сцена на Three.js: шар с процедурной текстурой, облака,
   атмосфера, кольца, луна. Отсюда — высадка на карту.
   ============================================================ */
(function (root) {
  'use strict';
  const SF = root.SF;
  const T = root.THREE;

  let screenEl = null;
  let canvas = null;
  let renderer = null;
  let scene = null;
  let cam = null;
  let planet = null;
  let clouds = null;
  let atmo = null;
  let ring = null;
  let moon = null;
  let stars = null;
  let sun = null;

  let raf = 0;
  let lastT = 0;
  let running = false;
  let landing = 0;

  const view = { spin: 0, tilt: 0.18, zoom: 3.1, targetZoom: 3.1, auto: true };
  let pending = null;

  /* ---------------- текстуры ---------------- */

  function hex(n) { return '#' + (n & 0xffffff).toString(16).padStart(6, '0'); }

  function seededRnd(key) {
    let seed = 1;
    for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) >>> 0;
    return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  }

  /** Многооктавный value-noise, замыкается по долготе. */
  function noiseSampler(key) {
    const rnd = seededRnd(key);
    const fields = [4, 8, 16, 32, 64].map((s) => {
      const gw = s * 2, gh = s;
      const arr = new Float32Array(gw * gh);
      for (let i = 0; i < arr.length; i++) arr[i] = rnd();
      return { gw, gh, arr };
    });
    const smooth = (t) => t * t * (3 - 2 * t);
    const at = (f, x, y) => f.arr[y * f.gw + ((x % f.gw) + f.gw) % f.gw];
    return (u, v) => {
      let sum = 0, norm = 0, amp = 0.56;
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        const fx = u * f.gw, fy = v * (f.gh - 1);
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = smooth(fx - x0), ty = smooth(fy - y0);
        const y1 = Math.min(f.gh - 1, y0 + 1);
        const a = at(f, x0, y0) * (1 - tx) + at(f, x0 + 1, y0) * tx;
        const b = at(f, x0, y1) * (1 - tx) + at(f, x0 + 1, y1) * tx;
        sum += (a * (1 - ty) + b * ty) * amp;
        norm += amp;
        amp *= 0.52;
      }
      return sum / norm;
    };
  }

  function rgb(n) { return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

  /** Процедурная карта планеты: шум по палитре и весам рельефа. */
  function planetTexture(def) {
    const W = 768, H = 384;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const pal = def.pal;

    const height = noiseSampler(def.id + '|h');
    const detail = noiseSampler(def.id + '|d');
    const tintN = noiseSampler(def.id + '|t');

    // взвешенный список цветов суши
    const keys = Object.keys(def.weights).filter((k) => pal[k] && k !== 'ocean');
    const total = keys.reduce((a, k) => a + def.weights[k], 0) || 1;
    const landPal = keys.map((k) => ({ k, w: def.weights[k] / total, rgb: rgb(pal[k][0]), rgb2: rgb(pal[k][1]) }));
    const pickLand = (t) => {
      let acc = 0;
      for (let i = 0; i < landPal.length; i++) {
        acc += landPal[i].w;
        if (t <= acc) return landPal[i];
      }
      return landPal[landPal.length - 1];
    };

    const oceanDeep = rgb(pal.ocean[1]);
    const oceanShallow = rgb(pal.ocean[0]);
    const ice = rgb(pal.ice[0]);
    const iceDark = rgb(pal.ice[1]);
    const seaLevel = def.water ? 0.54 : 0.0;
    const hot = !def.water && (def.temp >= 285 || def.rad >= 50);

    const img = g.createImageData(W, H);
    const d = img.data;
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      const lat = Math.abs(v - 0.5) * 2;
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const h = height(u, v);
        const det = detail(u, v);
        const tt = tintN(u, v);
        let r, gg, b;

        if (def.water && h < seaLevel) {
          const k = Math.min(1, h / seaLevel);
          r = oceanDeep[0] + (oceanShallow[0] - oceanDeep[0]) * k;
          gg = oceanDeep[1] + (oceanShallow[1] - oceanDeep[1]) * k;
          b = oceanDeep[2] + (oceanShallow[2] - oceanDeep[2]) * k;
        } else {
          const land = pickLand(tt);
          // высота над уровнем моря: светлее к «горам»
          const up = def.water ? Math.min(1, (h - seaLevel) / (1 - seaLevel)) : h;
          const mix = 0.1 + up * 0.62;
          r = land.rgb2[0] + (land.rgb[0] - land.rgb2[0]) * mix;
          gg = land.rgb2[1] + (land.rgb[1] - land.rgb2[1]) * mix;
          b = land.rgb2[2] + (land.rgb[2] - land.rgb2[2]) * mix;
          const shade = 0.72 + det * 0.3;
          r *= shade; gg *= shade; b *= shade;
        }

        // полярные шапки
        const iceEdge = hot ? 0.93 : 0.74;
        if (lat > iceEdge) {
          const k = Math.min(1, (lat - iceEdge) / (1 - iceEdge));
          const ic = k > 0.5 ? ice : iceDark;
          r = r + (ic[0] - r) * k;
          gg = gg + (ic[1] - gg) * k;
          b = b + (ic[2] - b) * k;
        }

        // раскалённые жилы у горячих миров
        if (hot && h > 0.42) {
          const vein = Math.abs(Math.sin((u * 11 + tt * 2.4 + det * 1.6) * Math.PI * 2));
          if (vein < 0.11) {
            const glowK = 1 - vein / 0.11;
            r = r + (255 - r) * glowK;
            gg = gg + (120 + det * 80 - gg) * glowK;
            b = b + (40 - b) * glowK;
          }
        }

        const o = (y * W + x) * 4;
        d[o] = Math.max(0, Math.min(255, r));
        d[o + 1] = Math.max(0, Math.min(255, gg));
        d[o + 2] = Math.max(0, Math.min(255, b));
        d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    const tex = new T.CanvasTexture(c);
    tex.wrapS = T.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  /** Полупрозрачные облака: только у миров с атмосферой. */
  function cloudTexture(def) {
    const W = 1024, H = 512;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const rnd = seededRnd(def.id + '|clouds');
    const n = Math.round(10 + (def.atmo || 0) * 12);
    for (let i = 0; i < n; i++) {
      const cx = rnd() * W, cy = H * (0.1 + rnd() * 0.8), r = 40 + rnd() * 120;
      for (let j = 0; j < 6; j++) {
        const x = cx + (rnd() - 0.5) * r * 1.8;
        const y = cy + (rnd() - 0.5) * r * 0.7;
        const rr = r * (0.3 + rnd() * 0.6);
        const grd = g.createRadialGradient(x, y, 0, x, y, rr);
        grd.addColorStop(0, 'rgba(255,255,255,' + (0.30 + rnd() * 0.3).toFixed(2) + ')');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(x, y, rr, 0, Math.PI * 2);
        g.fill();
      }
    }
    const tex = new T.CanvasTexture(c);
    tex.wrapS = T.RepeatWrapping;
    return tex;
  }

  function glowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.7)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }

  /* ---------------- сцена ---------------- */

  function buildScene() {
    scene = new T.Scene();
    scene.background = new T.Color(0x03040a);
    cam = new T.PerspectiveCamera(46, 1, 0.1, 200);
    cam.position.set(0, 0.4, view.zoom);

    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    scene.add(new T.AmbientLight(0x334466, 0.28));
    const key = new T.DirectionalLight(0xfff4e2, 1.35);
    key.position.set(4.2, 1.8, 1.1);
    scene.add(key);
    const rim = new T.DirectionalLight(0x5f8fff, 0.7);
    rim.position.set(-3, -1.4, -2);
    scene.add(rim);

    // звёзды
    const sg = new T.BufferGeometry();
    const N = 1400;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(2 * Math.random() - 1);
      const r = 60 + Math.random() * 60;
      pos[i * 3] = Math.sin(b) * Math.cos(a) * r;
      pos[i * 3 + 1] = Math.cos(b) * r;
      pos[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
    }
    sg.setAttribute('position', new T.BufferAttribute(pos, 3));
    stars = new T.Points(sg, new T.PointsMaterial({ color: 0xdfeaff, size: 0.32, sizeAttenuation: true, transparent: true, opacity: 0.9 }));
    scene.add(stars);

    sun = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: 0xfff0d0, transparent: true, blending: T.AdditiveBlending, depthWrite: false
    }));
    sun.scale.set(9, 9, 1);
    sun.position.set(22, 12, -26);
    scene.add(sun);
  }

  function buildPlanet(def) {
    const group = new T.Group();
    scene.add(group);

    const tex = planetTexture(def);
    const hot = !def.water && (def.temp >= 285 || def.rad >= 50);
    const mat = new T.MeshStandardMaterial({
      map: tex, roughness: 0.86, metalness: 0.05,
      emissive: new T.Color(hot ? 0x8a2a00 : 0x000000),
      emissiveMap: hot ? tex : null,
      emissiveIntensity: hot ? 0.5 : 0
    });
    planet = new T.Mesh(new T.SphereGeometry(1, 96, 64), mat);
    group.add(planet);

    if ((def.atmo || 0) > 0) {
      clouds = new T.Mesh(
        new T.SphereGeometry(1.012, 64, 40),
        new T.MeshStandardMaterial({
          map: cloudTexture(def), transparent: true, opacity: 0.55,
          roughness: 1, metalness: 0, depthWrite: false
        })
      );
      group.add(clouds);
    }

    const glow = (def.sky && def.sky.glow) || 0x59e0ff;
    atmo = new T.Mesh(
      new T.SphereGeometry(1.055, 48, 32),
      new T.MeshBasicMaterial({
        color: glow, transparent: true, opacity: (def.atmo || 0) === 0 ? 0.06 : 0.16,
        side: T.BackSide, blending: T.AdditiveBlending, depthWrite: false
      })
    );
    group.add(atmo);

    // Кольца — у части миров (газовые/ледяные).
    const hasRing = def.id === 'gliese' || def.id === 'hd40307' || def.id === 'wolf';
    if (hasRing) {
      ring = new T.Mesh(
        new T.RingGeometry(1.42, 2.15, 128, 1),
        new T.MeshBasicMaterial({
          color: 0xc9d8ff, transparent: true, opacity: 0.22,
          side: T.DoubleSide, depthWrite: false
        })
      );
      ring.rotation.x = Math.PI / 2.15;
      ring.rotation.z = 0.22;
      group.add(ring);
    }

    // Луна: маленький серый шар на орбите.
    moon = new T.Mesh(
      new T.SphereGeometry(0.075, 24, 16),
      new T.MeshStandardMaterial({ color: 0xbfc4cc, roughness: 1, metalness: 0 })
    );
    group.add(moon);

    group.rotation.z = view.tilt;
    return group;
  }

  function clearPlanet() {
    if (!scene) return;
    for (let i = scene.children.length - 1; i >= 0; i--) {
      const o = scene.children[i];
      if (o.isLight || o === stars || o === sun) continue;
      scene.remove(o);
      o.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (m.material.map) m.material.map.dispose();
          m.material.dispose();
        }
      });
    }
    planet = clouds = atmo = ring = moon = null;
  }

  /* ---------------- экран ---------------- */

  function buildScreen() {
    screenEl = document.getElementById('screen-orbit');
    if (!screenEl) return;
    screenEl.innerHTML = `
      <canvas id="orbitCanvas"></canvas>
      <div class="orb-hud">
        <div class="orb-card" id="orbCard"></div>
        <div class="orb-actions">
          <button class="btn-primary" id="orbLand">🛬 Высадиться</button>
          <button class="btn-ghost" id="orbBack">↩ К перелёту</button>
          <div class="orb-hint">Тяни мышью или пальцем — вращение · колесо / пинч — зум</div>
        </div>
      </div>
      <div class="orb-fade" id="orbFade"></div>
    `;
    canvas = document.getElementById('orbitCanvas');
    document.getElementById('orbLand').onclick = () => { if (SF.game.audio) SF.game.audio.click(); doLand(); };
    document.getElementById('orbBack').onclick = () => {
      if (SF.game.audio) SF.game.audio.click();
      const p = pending;
      close();
      if (p && SF.flight) SF.flight.open(p.id, p.opts);
    };
    bindInput();
  }

  function paintCard(def) {
    const card = document.getElementById('orbCard');
    if (!card) return;
    const bar = (v, max) => '<i style="width:' + Math.max(4, Math.min(100, (v / max) * 100)).toFixed(0) + '%"></i>';
    const res = def.res || {};
    card.innerHTML = `
      <div class="orb-title">
        <span class="orb-icon">${def.icon || '🪐'}</span>
        <div><b>${def.name}</b><small>${def.tag || ''}</small></div>
      </div>
      <div class="orb-row"><span>Атмосфера</span><div class="orb-bar">${bar(def.atmo || 0, 4)}</div><em>${def.atmo || 0}/4</em></div>
      <div class="orb-row"><span>Температура</span><div class="orb-bar hot">${bar(Math.max(0, (def.temp || 0) - 220), 100)}</div><em>${def.temp || 0}K</em></div>
      <div class="orb-row"><span>Радиация</span><div class="orb-bar rad">${bar(def.rad || 0, 100)}</div><em>${def.rad || 0}</em></div>
      <div class="orb-row"><span>Гравитация</span><div class="orb-bar">${bar(def.grav || 1, 2)}</div><em>${(def.grav || 1).toFixed(1)}g</em></div>
      <p class="orb-desc">${def.desc || ''}</p>
      <div class="orb-res">
        <span>⛓ ${res.metal || 0}</span>
        <span>🌿 ${res.bio || 0}</span>
        <span>💎 ${res.rare || 0}</span>
      </div>`;
  }

  /* ---------------- ввод ---------------- */

  let drag = null;
  let pinch = 0;

  function onDown(e) {
    drag = { x: e.clientX, y: e.clientY };
    view.auto = false;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
  }
  function onMove(e) {
    if (drag) {
      view.spin += (e.clientX - drag.x) * 0.006;
      view.tilt = Math.max(-0.9, Math.min(0.9, view.tilt + (e.clientY - drag.y) * 0.004));
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  }
  function onUp(e) {
    drag = null;
    if (e && e.pointerId !== undefined) {
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    clearTimeout(view.idle);
    view.idle = setTimeout(() => { view.auto = true; }, 2600);
  }
  function onWheel(e) {
    e.preventDefault();
    view.targetZoom = Math.max(1.45, Math.min(6.5, view.targetZoom * (e.deltaY > 0 ? 1.1 : 0.9)));
  }

  function bindInput() {
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2) {
        const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
        if (pinch) view.targetZoom = Math.max(1.45, Math.min(6.5, view.targetZoom * (pinch / d)));
        pinch = d;
      }
    }, { passive: true });
    canvas.addEventListener('touchend', () => { pinch = 0; });
  }

  /* ---------------- цикл ---------------- */

  function resize() {
    if (!renderer) return;
    const w = root.innerWidth, h = root.innerHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }

  function loop(now) {
    if (!running) return;
    raf = root.requestAnimationFrame(loop);
    const rawDt = lastT ? (now - lastT) / 1000 : 0.016;
    const dt = Math.min(0.05, rawDt);
    lastT = now;

    if (view.auto) view.spin += dt * 0.06;
    view.zoom += (view.targetZoom - view.zoom) * Math.min(1, dt * 5);
    if (planet) {
      planet.parent.rotation.y = view.spin;
      planet.parent.rotation.z = view.tilt;
      planet.rotation.y = 0;
    }
    if (clouds) clouds.rotation.y += dt * 0.012;
    if (ring) ring.rotation.z += dt * 0.02;
    if (moon) {
      const a = now * 0.00016;
      moon.position.set(Math.cos(a) * 4.6, Math.sin(a * 0.7) * 1.1, Math.sin(a) * 4.6);
      moon.visible = moon.position.z < 2.2;   // не подлетаем к камере вплотную
    }
    if (stars) stars.rotation.y += dt * 0.004;

    if (landing > 0) {
      landing += Math.min(0.12, rawDt);
      const k = Math.min(1, landing / 1.05);
      view.zoom = view.zoom + (1.18 - view.zoom) * Math.min(1, dt * 3.2);
      cam.position.z = view.zoom;
      cam.position.y = 0.4 * (1 - k);
      const fade = document.getElementById('orbFade');
      if (fade) fade.style.opacity = String(Math.min(1, Math.max(0, (k - 0.45) / 0.45)));
      if (k >= 1) {
        const p = pending;
        running = false;
        root.cancelAnimationFrame(raf);
        if (p) SF.game.landFromFlight(p.id, p.cargo, p.opts);
        return;
      }
    } else {
      cam.position.z = view.zoom;
      cam.lookAt(0, 0, 0);
    }

    renderer.render(scene, cam);
  }

  /* ---------------- открытие/закрытие ---------------- */

  function open(planetId, cargo, opts) {
    if (!T) { SF.ui.toast('Three.js не загрузился', 'warn'); return; }
    const def = (SF.PLANETS || []).find((p) => p.id === planetId) || (SF.PLANETS || [])[0];
    if (!def) return;
    pending = { id: planetId, cargo: cargo || {}, opts: opts || {} };
    if (!screenEl) buildScreen();
    if (!screenEl) return;
    SF.ui.showScreen('orbit');
    if (!scene) buildScene();
    clearPlanet();
    buildPlanet(def);
    paintCard(def);
    const fade = document.getElementById('orbFade');
    if (fade) fade.style.opacity = '0';

    view.spin = 0.6;
    view.tilt = 0.18;
    view.zoom = 4.4;
    view.targetZoom = 3.1;
    view.auto = true;
    landing = 0;

    resize();
    running = true;
    lastT = 0;
    root.cancelAnimationFrame(raf);
    raf = root.requestAnimationFrame(loop);
    if (SF.game.audio && SF.game.audio.arrive) SF.game.audio.arrive();
  }

  function doLand() {
    if (landing > 0) return;
    landing = 0.0001;
    view.auto = false;
  }

  function close() {
    running = false;
    landing = 0;
    root.cancelAnimationFrame(raf);
    raf = 0;
    pending = null;
    const fade = document.getElementById('orbFade');
    if (fade) fade.style.opacity = '0';
  }

  function isOpen() { return running; }

  SF.orbit = {
    open, close, isOpen, resize,
    debug: () => ({ running, landing, raf, spin: view.spin, zoom: view.zoom, pending: !!pending })
  };
})(window);
