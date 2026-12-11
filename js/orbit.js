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
  let ringOuter = null;
  let moon = null;
  let moons = [];
  let stars = null;
  let sun = null;
  let skyDome = null;
  let debris = null;
  let station = null;
  let orbitDust = null;

  let raf = 0;
  let lastT = 0;
  let running = false;
  let landing = 0;

  // выбор точки высадки
  let markerGroup = null;
  let markers = [];
  let picked = 0;
  let capsule = null;
  let lastPick = null;
  const SUN_DIR = { x: 4.2, y: 1.8, z: 1.1 };

  const view = { spin: 0, tilt: 0.18, zoom: 3.1, targetZoom: 3.1, minZoom: 1.45, auto: true };
  let fitZ = 3.4;   // дистанция, на которой шар целиком влезает в кадр
  let pending = null;

  /* ---------------- текстуры ---------------- */

  function hex(n) { return '#' + (n & 0xffffff).toString(16).padStart(6, '0'); }

  /** Круглая мягкая точка: Points без текстуры рисует квадраты. */
  let dotTex = null;
  function softDot() {
    if (dotTex) return dotTex;
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grd.addColorStop(0.7, 'rgba(255,255,255,0.25)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 32, 32);
    dotTex = new T.CanvasTexture(c);
    return dotTex;
  }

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

  /**
   * Огни городов для ночной стороны: россыпь тёплых точек только на суше
   * и только в низинах — как реальные поселения у воды.
   */
  function cityTexture(def) {
    const W = 1536, H = 768;   // 2× плотность: точки не превращаются в квадраты
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const height = noiseSampler(def.id + '|h');
    const seaLevel = def.water ? 0.54 : 0;
    const rnd = seededRnd(def.id + '|c');
    let placed = 0;
    for (let guard = 0; guard < 26000 && placed < 700; guard++) {
      const u = rnd();
      const v = 0.06 + rnd() * 0.88;
      const elev = height(u, v);
      if (def.water && elev < seaLevel + 0.02) continue;
      if (!def.water && elev > 0.82) continue;
      const x = Math.round(u * W);
      const y = Math.round(v * (H - 1));
      const r = 1.4 + rnd() * 2.6;
      const warm = rnd();
      const core = warm > 0.72 ? '255,246,214' : (warm > 0.4 ? '255,214,140' : '255,176,96');
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(' + core + ',0.95)');
      grd.addColorStop(0.45, 'rgba(' + core + ',0.55)');
      grd.addColorStop(1, 'rgba(' + core + ',0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      placed++;
    }
    const tex = new T.CanvasTexture(c);
    tex.wrapS = T.RepeatWrapping;
    tex.minFilter = T.LinearFilter;      // без мипмапов: точки не «расплываются» в блины
    tex.generateMipmaps = false;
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

    // Рендерер переиспользуем: контекст один на всё время жизни страницы.
    if (!renderer) renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false });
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
    stars = new T.Points(sg, new T.PointsMaterial({
      color: 0xdfeaff, size: 0.42, sizeAttenuation: true, map: softDot(),
      transparent: true, opacity: 0.9, depthWrite: false, alphaTest: 0.02
    }));
    scene.add(stars);
    // ближняя пыль: даёт ощущение полёта вокруг планеты
    const dg = new T.BufferGeometry();
    const DN = 320;
    const dpos = new Float32Array(DN * 3);
    for (let i = 0; i < DN; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(2 * Math.random() - 1);
      const r = 7.5 + Math.random() * 6;   // держим пыль дальше камеры, иначе близкие точки — гигантские квадраты
      dpos[i * 3] = Math.sin(b) * Math.cos(a) * r;
      dpos[i * 3 + 1] = Math.cos(b) * r * 0.7;
      dpos[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
    }
    dg.setAttribute('position', new T.BufferAttribute(dpos, 3));
    orbitDust = new T.Points(dg, new T.PointsMaterial({
      color: 0xcfe4ff, size: 0.09, map: softDot(), transparent: true, opacity: 0.45,
      depthWrite: false, alphaTest: 0.02
    }));
    scene.add(orbitDust);

    sun = new T.Sprite(new T.SpriteMaterial({
      map: glowTexture(), color: 0xfff0d0, transparent: true, blending: T.AdditiveBlending, depthWrite: false
    }));
    sun.scale.set(9, 9, 1);
    sun.position.set(22, 12, -26);
    scene.add(sun);
  }

  /** Небо, спутники, обломки и станция — своё для каждого типа планеты. */
  function buildOrbitExtras(def) {
    const sky = def.sky || {};
    const orb = def.orbit || {};

    // панорама с секторами (тот же генератор, что и на поверхности)
    if (SF.render3d && SF.render3d.makeSky) {
      const tex = SF.render3d.makeSky('orbit|' + def.id, sky, { w: 4096, dim: 0.4 });
      tex.mapping = T.EquirectangularReflectionMapping;
      skyDome = new T.Mesh(
        new T.SphereGeometry(150, 48, 32),
        new T.MeshBasicMaterial({ map: tex, side: T.BackSide, depthWrite: false, fog: false })
      );
      skyDome.rotation.y = seededRnd(def.id + '|sky')() * Math.PI * 2;
      scene.add(skyDome);
    }

    // обломки: пылевое кольцо у мёртвых и выжженных миров
    if (orb.debris) {
      const rnd = seededRnd(def.id + '|deb');
      const DN = 420;
      const g = new T.BufferGeometry();
      const pos = new Float32Array(DN * 3);
      for (let i = 0; i < DN; i++) {
        const a = rnd() * Math.PI * 2;
        const r = 1.55 + rnd() * 0.55;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = (rnd() - 0.5) * 0.12;
        pos[i * 3 + 2] = Math.sin(a) * r;
      }
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      debris = new T.Points(g, new T.PointsMaterial({
        color: 0xc0b4a4, size: 0.05, map: softDot(), transparent: true, opacity: 0.85,
        depthWrite: false, alphaTest: 0.02
      }));
      debris.rotation.x = 0.32;
      debris.rotation.z = 0.14;
      scene.add(debris);
    }

    // орбитальная станция: цилиндр, панели и маяк
    if (orb.station) {
      station = new T.Group();
      const hull = new T.Mesh(
        new T.CylinderGeometry(0.022, 0.022, 0.14, 10),
        new T.MeshStandardMaterial({ color: 0xd9e3ee, roughness: 0.5, metalness: 0.6 })
      );
      hull.rotation.z = Math.PI / 2;
      station.add(hull);
      const panelMat = new T.MeshStandardMaterial({ color: 0x2a5aa8, roughness: 0.35, metalness: 0.5,
        emissive: 0x0a1a3a, emissiveIntensity: 0.6 });
      for (const sx of [-1, 1]) {
        const p = new T.Mesh(new T.BoxGeometry(0.13, 0.006, 0.06), panelMat);
        p.position.x = sx * 0.14;
        station.add(p);
      }
      const beacon = new T.Sprite(new T.SpriteMaterial({
        map: glowTexture(), color: 0xff6a5a, transparent: true,
        blending: T.AdditiveBlending, depthWrite: false
      }));
      beacon.scale.set(0.12, 0.12, 1);
      beacon.position.y = 0.05;
      station.add(beacon);
      station.userData.beacon = beacon;
      scene.add(station);
    }

    // луны по конфигу: у каждого мира свой набор
    moons = (orb.moons || []).map((m, i) => {
      const mesh = new T.Mesh(
        new T.SphereGeometry(m.size, 24, 16),
        new T.MeshStandardMaterial({ color: m.color || 0xbfc4cc, roughness: 1, metalness: 0 })
      );
      const orbitGroup = new T.Group();
      orbitGroup.rotation.x = m.tilt || 0;
      orbitGroup.add(mesh);
      scene.add(orbitGroup);
      return { mesh, group: orbitGroup, r: m.r || 4.6, speed: m.speed || 1, phase: i * 2.1 };
    });
    moon = moons.length ? moons[0].mesh : null;

    if (orbitDust) orbitDust.material.color.set(sky.pColor || 0xcfe4ff);

    // солнце: размер и цвет из темы
    if (sun) {
      sun.material.color.set(orb.sunColor || sky.sun || 0xfff0d0);
      const sz = orb.sunSize || 9;
      sun.scale.set(sz, sz, 1);
    }
  }

  function buildPlanet(def) {
    const group = new T.Group();
    scene.add(group);

    const tex = planetTexture(def);
    const hot = !def.water && (def.temp >= 285 || def.rad >= 50);
    const mat = new T.MeshStandardMaterial({
      map: tex, roughness: 0.86, metalness: 0.05,
      emissive: new T.Color(hot ? 0x8a2a00 : 0xffffff),
      emissiveMap: hot ? tex : cityTexture(def),
      emissiveIntensity: hot ? 0.5 : 0.9
    });
    // Терминатор: свечение (лавы и огни городов) видно только на ночной стороне.
    mat.userData.uSun = { value: new T.Vector3(0, 0, 1) };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSun = mat.userData.uSun;
      sh.fragmentShader = 'uniform vec3 uSun;\n' + sh.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float nightNdl = dot(normalize(vNormal), uSun);
         totalEmissiveRadiance *= smoothstep(0.25, -0.2, nightNdl);`
      );
    };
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
    const hasRing = !!(def.sky && def.sky.distant && def.sky.distant.ring);
    if (hasRing) {
      const rc = (def.sky.distant.ringColor) || 0xc9d8ff;
      ring = new T.Mesh(
        new T.RingGeometry(1.4, 1.95, 128, 1),
        new T.MeshBasicMaterial({ color: rc, transparent: true, opacity: 0.18,
          side: T.DoubleSide, depthWrite: false })
      );
      ring.rotation.x = Math.PI / 2.15;
      ring.rotation.z = 0.22;
      group.add(ring);
      // второй, разреженный слой — кольцо выглядит объёмнее
      ringOuter = new T.Mesh(
        new T.RingGeometry(2.1, 2.42, 128, 1),
        new T.MeshBasicMaterial({ color: rc, transparent: true, opacity: 0.1,
          side: T.DoubleSide, depthWrite: false })
      );
      ringOuter.rotation.copy(ring.rotation);
      group.add(ringOuter);
    }

    group.rotation.y = view.spin;   // цикл обновит, но раскладке площадок нужна текущая ориентация
    group.rotation.z = view.tilt;
    buildMarkers(def, group);
    return group;
  }

  /**
   * Шесть площадок высадки, раскиданных по сфере «золотой спиралью».
   * Высоту берём из той же карты рельефа, что и текстуру, — поэтому океан
   * виден как океан, а плато как плато.
   */
  function buildMarkers(def, group) {
    markerGroup = new T.Group();
    group.add(markerGroup);
    markers = [];
    const height = noiseSampler(def.id + '|h');
    const seaLevel = def.water ? 0.54 : 0;
    const shift = seededRnd(def.id + '|m')() * Math.PI * 2;
    const N = 6;
    const rnd = seededRnd(def.id + '|mp');
    const elevOf = (d) => {
      const u = ((Math.atan2(d.z, -d.x) / (Math.PI * 2)) % 1 + 1) % 1;
      const v = Math.acos(Math.max(-1, Math.min(1, d.y))) / Math.PI;
      return height(u, v);
    };
    for (let i = 0; i < N; i++) {
      // Площадки раскладываем по видимой стороне: игрок сразу видит все варианты.
      const phi = shift + (i / N) * Math.PI * 2;
      const theta = 0.42 + (i % 3) * 0.19;
      const dir = new T.Vector3(
        Math.sin(theta) * Math.cos(phi),
        Math.sin(theta) * Math.sin(phi),
        Math.cos(theta)
      ).normalize();
      // Если площадка попала в океан — сдвигаем к ближайшей суше.
      let elev = elevOf(dir);
      if (def.water && elev < seaLevel + 0.02) {
        for (let k = 0; k < 48; k++) {
          const a = rnd() * Math.PI * 2;
          const b = 0.1 + rnd() * 0.3;
          const cand = dir.clone()
            .addScaledVector(new T.Vector3(Math.cos(a), Math.sin(a) * 0.6, Math.sin(a)).normalize(), b)
            .normalize();
          const e2 = elevOf(cand);
          if (e2 >= seaLevel + 0.03) { dir.copy(cand); elev = e2; break; }
        }
      }
      const ocean = def.water ? elev < seaLevel + 0.02 : false;
      const mesh = new T.Group();
      const ringMat = new T.MeshBasicMaterial({
        color: ocean ? 0x7f8ea3 : 0x59e0ff, transparent: true, opacity: ocean ? 0.35 : 0.85,
        side: T.DoubleSide, depthWrite: false
      });
      const ring = new T.Mesh(new T.RingGeometry(0.068, 0.115, 28), ringMat);
      const dotMat = new T.MeshBasicMaterial({
        color: ocean ? 0x7f8ea3 : 0xeafcff, transparent: true, opacity: 0.9, depthWrite: false
      });
      const dot = new T.Mesh(new T.CircleGeometry(0.034, 20), dotMat);
      mesh.add(ring);
      mesh.add(dot);
      const beam = new T.Mesh(
        new T.CylinderGeometry(0.005, 0.005, 0.075, 6, 1, true),
        new T.MeshBasicMaterial({
          color: 0xffc35a, transparent: true, opacity: 0.55,
          blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide
        })
      );
      beam.position.set(0, 0, 0.038);
      beam.visible = false;
      mesh.add(beam);
      mesh.position.copy(dir).multiplyScalar(1.006);
      mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), dir);
      markerGroup.add(mesh);
      markers.push({ dir, mesh, ring, dot, beam, ocean, elev, trait: 'plain' });
    }
    assignTraits(def, elevOf, seaLevel);
    // по умолчанию — самая «центральная» видимая площадка на суше
    picked = autoPick();
    paintMarkers();
  }

  /**
   * Типы площадок. Абсолютные пороги высоты не работают: у каждого мира свой
   * рельеф, и на ровной планете все шесть точек выходили «равниной». Поэтому
   * типы раздаём по ранжированию — самая высокая точка это плато, дальше
   * предгорья, у воды побережье. Так у игрока всегда есть выбор сложности.
   */
  function assignTraits(def, elevOf, seaLevel) {
    const nearWater = (dir) => {
      if (!def.water) return false;
      const t = new T.Vector3();
      const side = new T.Vector3();
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2;
        side.set(Math.cos(a), 0, Math.sin(a)).cross(dir);
        if (side.lengthSq() < 1e-6) continue;
        t.copy(dir).addScaledVector(side.normalize(), 0.07).normalize();
        if (elevOf(t) < seaLevel) return true;
      }
      return false;
    };
    const land = markers.filter((m) => !m.ocean).sort((a, b) => b.elev - a.elev);
    land.forEach((m, i) => {
      const lat = Math.abs(Math.asin(Math.max(-1, Math.min(1, m.dir.y))));
      if (i === 0) m.trait = lat > 0.5 ? 'polar' : 'plateau';
      else if (i <= 2) m.trait = 'hill';
      else m.trait = nearWater(m.dir) ? 'coast' : 'plain';
    });
  }

  /** Самая центральная видимая площадка на суше (камера смотрит с +Z). */
  function autoPick() {
    const q = planet && planet.parent ? planet.parent.quaternion : null;
    const w = new T.Vector3();
    const SIT = SF.SITE_TRAITS || {};
    let best = -1, bestZ = -2, easy = -1, easyZ = -2, fallback = -1, fbZ = -2;
    markers.forEach((m, i) => {
      w.copy(m.dir);
      if (q) w.applyQuaternion(q);
      if (w.z > fbZ) { fbZ = w.z; fallback = i; }
      if (m.ocean) return;
      if (w.z > bestZ) { bestZ = w.z; best = i; }
      const diff = (SIT[m.trait] && SIT[m.trait].diff) || 1;
      if (diff <= 1 && w.z > easyZ) { easyZ = w.z; easy = i; }
    });
    // по умолчанию — мягкий старт, чтобы первый заход не начинался с ★★★
    if (easy >= 0 && easyZ > 0.15) return easy;
    if (best >= 0 && bestZ > 0.15) return best;
    return fallback >= 0 ? fallback : 0;
  }

  /** Индексы площадок на видимой стороне планеты (камера смотрит с +Z). */
  function frontMarkers() {
    if (!planet) return [];
    const out = [];
    const q = planet.parent ? planet.parent.quaternion : null;
    const w = new T.Vector3();
    const toCam = new T.Vector3();
    markers.forEach((m, i) => {
      w.copy(m.dir);
      if (q) w.applyQuaternion(q);
      toCam.copy(cam.position).sub(w).normalize();
      if (w.normalize().dot(toCam) > 0.15) out.push(i);
    });
    return out;
  }

  function paintMarkers() {
    markers.forEach((m, i) => {
      const on = i === picked;
      const col = m.ocean ? 0x7f8ea3 : (on ? 0xffa726 : 0x59e0ff);
      m.ring.material.color.setHex(col);
      m.dot.material.color.setHex(on ? 0xfff2d8 : (m.ocean ? 0x7f8ea3 : 0xeafcff));
      m.ring.material.opacity = m.ocean ? 0.3 : (on ? 1 : 0.8);
      m.beam.visible = on;
      m.beam.material.color.setHex(m.ocean ? 0x7f8ea3 : 0xffb347);
      const s = on ? 1.75 : 1;
      m.mesh.scale.setScalar(s);
    });
    const el = document.getElementById('orbPickInfo');
    if (!el) return;
    const m = markers[picked];
    if (!m) { el.textContent = ''; return; }
    if (m.ocean) {
      el.innerHTML = '<b>Точка высадки</b> · площадка ' + (picked + 1) + ' из ' + markers.length +
        ' · 🌊 океан — не подходит';
      el.classList.add('bad');
      return;
    }
    const tr = (SF.SITE_TRAITS && SF.SITE_TRAITS[m.trait]) || null;
    const stars = tr ? '★'.repeat(tr.diff) + '☆'.repeat(3 - tr.diff) : '';
    const plus = tr ? [
      tr.res.metal ? (tr.res.metal > 0 ? '+' : '') + tr.res.metal + '⛓' : '',
      tr.res.bio ? (tr.res.bio > 0 ? '+' : '') + tr.res.bio + '🌿' : '',
      tr.res.sci ? (tr.res.sci > 0 ? '+' : '') + tr.res.sci + '🔬' : ''
    ].filter(Boolean).join(' ') : '';
    el.innerHTML =
      '<span class="orb-l1"><b>' + (tr ? tr.icon + ' ' + tr.name : 'Площадка') + '</b> · старт ' + stars + '</span>' +
      '<span class="orb-l2">площадка ' + (picked + 1) + ' из ' + markers.length + (plus ? ' · ' + plus : '') + '</span>' +
      (tr ? '<span class="orb-tip">' + tr.desc + '</span>' : '');
    el.classList.remove('bad');
  }

  /** Экранный подбор маркера: тап ближе 70px к любому из них. */
  function pickAt(cx, cy) {
    if (!markers.length || !planet) return false;
    const rect = canvas.getBoundingClientRect();
    const v = new T.Vector3();
    const w = new T.Vector3();
    let best = -1;
    let bestD = 70;
    const q = planet.parent ? planet.parent.quaternion : null;
    markers.forEach((m, i) => {
      w.copy(m.dir);
      if (q) w.applyQuaternion(q);
      v.copy(w).project(cam);
      if (w.clone().normalize().dot(cam.position.clone().sub(w).normalize()) < 0.12) return;
      const x = (v.x * 0.5 + 0.5) * rect.width;
      const y = (-v.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(x - cx, y - cy);
      if (d < bestD) { bestD = d; best = i; }
    });
    lastPick = { cx: Math.round(cx), cy: Math.round(cy), best, bestD: Math.round(bestD) };
    if (best < 0) return false;
    if (markers[best].ocean) {
      SF.ui.toast('🌊 Океан — выберите площадку на суше', 'warn');
      return true;
    }
    picked = best;
    paintMarkers();
    if (SF.game.audio) SF.game.audio.click();
    return true;
  }

  /** Мировая точка высадки для игровой карты. */
  function pickedDir() {
    const m = markers[picked];
    if (!m || !planet) return null;
    const w = m.dir.clone().applyQuaternion(planet.parent.quaternion).normalize();
    return [w.x, w.y, w.z];
  }

  function clearPlanet() {
    if (!scene) return;
    for (let i = scene.children.length - 1; i >= 0; i--) {
      const o = scene.children[i];
      if (o.isLight || o === stars || o === sun || o === orbitDust) continue;
      scene.remove(o);
      o.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (m.material.map) m.material.map.dispose();
          // огни городов живут в emissiveMap — без этого текстура 1536×768 утекает
          if (m.material.emissiveMap) m.material.emissiveMap.dispose();
          m.material.dispose();
        }
      });
    }
    planet = clouds = atmo = ring = ringOuter = moon = null;
    moons = []; skyDome = debris = station = null;   // пыль живёт всю сессию, её не трогаем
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
          <div class="orb-pick" id="orbPickInfo"></div>
          <button class="btn-primary" id="orbLand">🛬 Высадиться здесь</button>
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
      </div>
      ${scanBlock(def)}`;

    const btn = document.getElementById('orbScan');
    if (btn) btn.onclick = () => {
      const g = (SF.game && SF.game.state && SF.game.state.galaxy) || null;
      const r = SF.survey.scan(g, def.id);
      if (!r.ok) {
        if (SF.game.audio && SF.game.audio.error) SF.game.audio.error();
        SF.ui.toast(r.message, 'warn');
        return;
      }
      if (SF.game.audio) SF.game.audio.click();
      SF.ui.toast(r.message, 'ok');
      paintCard(def);
    };
  }

  /** Блок разведки в карточке планеты: отчёт или кнопка зонда. */
  function scanBlock(def) {
    if (!SF.survey) return '';
    const g = (SF.game && SF.game.state && SF.game.state.galaxy) || null;
    const rep = SF.survey.get(g, def.id);
    if (rep) {
      return '<div class="orb-scan-head">✓ Разведка выполнена</div>' + SF.ui.surveyHtml(rep);
    }
    const cost = SF.survey.COST.crystals;
    const afford = SF.survey.canAfford(g);
    return `<button class="orb-scan ${afford ? '' : 'off'}" id="orbScan">
        🔍 Отправить зонд <small>${cost} 💎</small></button>
      <div class="orb-hint2">Без разведки известны только орбитальные параметры:
        ресурсы, флора и опасности скрыты</div>`;
  }

  /* ---------------- ввод ---------------- */

  let drag = null;
  let pinch = 0;

  function onDown(e) {
    drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
    view.auto = false;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
  }
  function onMove(e) {
    if (drag) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 8) drag.moved = true;
      view.spin += (e.clientX - drag.x) * 0.006;
      view.tilt = Math.max(-0.9, Math.min(0.9, view.tilt + (e.clientY - drag.y) * 0.004));
      drag.x = e.clientX;
      drag.y = e.clientY;
    }
  }
  function onUp(e) {
    const wasClick = drag && !drag.moved && landing === 0;
    const cx = e && e.clientX !== undefined ? e.clientX - canvas.getBoundingClientRect().left : 0;
    const cy = e && e.clientY !== undefined ? e.clientY - canvas.getBoundingClientRect().top : 0;
    drag = null;
    if (e && e.pointerId !== undefined) {
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    if (wasClick) pickAt(cx, cy);
    clearTimeout(view.idle);
    view.idle = setTimeout(() => { view.auto = true; }, 2600);
  }
  function onWheel(e) {
    e.preventDefault();
    view.targetZoom = Math.max(view.minZoom, Math.min(view.minZoom * 2.6, view.targetZoom * (e.deltaY > 0 ? 1.1 : 0.9)));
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
        if (pinch) view.targetZoom = Math.max(view.minZoom, Math.min(view.minZoom * 2.6, view.targetZoom * (pinch / d)));
        pinch = d;
      }
    }, { passive: true });
    canvas.addEventListener('touchend', () => { pinch = 0; });
  }

  /* ---------------- цикл ---------------- */

  // Радиус кадра: планета (1) + атмосфера (1.055) + маркеры, плюс запас под верхний и нижний HUD.
  const FIT_RADIUS = 1.22;

  function fitDistance() {
    const vFov = (cam.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * cam.aspect);
    return Math.max(FIT_RADIUS / Math.sin(vFov / 2), FIT_RADIUS / Math.sin(hFov / 2));
  }

  function resize() {
    if (!renderer) return;
    const w = root.innerWidth, h = root.innerHeight;
    if (w < 2 || h < 2) return;   // при повороте WebView успевает отдать нулевой размер
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const wasFit = view.targetZoom <= fitZ * 1.05;   // игрок не отъезжал вручную
    // На вертикальном телефоне шар в прежнем зуме не влезал по ширине.
    fitZ = fitDistance();
    view.minZoom = fitZ * 0.92;
    if (wasFit) view.targetZoom = fitZ;
    else if (view.targetZoom < fitZ) view.targetZoom = fitZ;
    if (view.zoom < view.minZoom) view.zoom = view.minZoom;
  }

  // Без подписки на resize буфер canvas оставался прежним и планета растягивалась.
  root.addEventListener('resize', () => { if (running) resize(); });
  root.addEventListener('orientationchange', () => {
    setTimeout(() => { if (running) resize(); }, 250);
  });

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
    if (ringOuter) ringOuter.rotation.z += dt * 0.014;
    moons.forEach((m) => {
      const a = now * 0.00016 * m.speed + m.phase;
      m.mesh.position.set(Math.cos(a) * m.r, Math.sin(a * 0.6) * 0.55, Math.sin(a) * m.r);
      m.mesh.visible = m.mesh.position.z < m.r * 0.45;   // не подлетаем к камере вплотную
    });
    if (debris) debris.rotation.y += dt * 0.05;
    if (orbitDust) orbitDust.rotation.y -= dt * 0.012;
    if (skyDome) skyDome.rotation.y += dt * 0.0035;
    if (station) {
      const a = now * 0.00009;
      station.position.set(Math.cos(a) * 1.95, Math.sin(a * 0.8) * 0.42, Math.sin(a) * 1.95);
      station.lookAt(0, 0, 0);
      const beacon = station.userData.beacon;
      if (beacon) beacon.material.opacity = 0.35 + Math.abs(Math.sin(now * 0.004)) * 0.65;
    }
    if (stars) {
      stars.rotation.y += dt * 0.004;
      stars.material.opacity = 0.82 + Math.sin(now * 0.0016) * 0.1;   // мерцание
    }

    if (planet && planet.material && planet.material.userData.uSun) {
      planet.material.userData.uSun.value
        .set(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)
        .transformDirection(cam.matrixWorldInverse);
    }
    if (markers.length && planet) {
      const t = now * 0.004;
      const w = new T.Vector3();
      const toCam = new T.Vector3();
      const q = planet.parent ? planet.parent.quaternion : null;
      markers.forEach((m, i) => {
        w.copy(m.dir);
        if (q) w.applyQuaternion(q);
        toCam.copy(cam.position).sub(w).normalize();
        const front = w.normalize().dot(toCam) > 0.15;
        m.mesh.visible = front;
        if (m.ocean || !front) return;
        const k = i === picked ? 1.75 + Math.sin(t * 2.2) * 0.22 : 1 + Math.sin(t + i) * 0.06;
        m.mesh.scale.setScalar(k);
      });
    }
    if (capsule) {
      capsule.userData.t = Math.min(1, capsule.userData.t + Math.min(0.06, rawDt) / 0.95);
      const k = capsule.userData.t;
      const from = capsule.userData.from;
      const to = capsule.userData.to;
      const dir = from.clone().lerp(to, k * k);
      capsule.position.copy(dir);
      capsule.lookAt(0, 0, 1);
      capsule.rotateX(Math.PI / 2);
      capsule.scale.setScalar(1 - k * 0.45);
      if (capsule.userData.glow) capsule.userData.glow.material.opacity = 0.55 * (1 - k);
    }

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
    picked = 0;
    // ориентация планеты нужна ДО раскладки площадок: автовыбор смотрит, что видно
    view.spin = 0.6;
    view.tilt = 0.18;
    view.auto = true;
    clearPlanet();
    buildPlanet(def);
    buildOrbitExtras(def);
    paintCard(def);
    const fade = document.getElementById('orbFade');
    if (fade) fade.style.opacity = '0';
    landing = 0;
    capsule = null;

    resize();
    view.zoom = fitZ * 1.28;     // мягкий подлёт к планете
    view.targetZoom = fitZ;
    running = true;
    lastT = 0;
    root.cancelAnimationFrame(raf);
    raf = root.requestAnimationFrame(loop);
    if (SF.game.audio && SF.game.audio.arrive) SF.game.audio.arrive();
  }

  function doLand() {
    if (landing > 0) return;
    const m = markers[picked];
    if (m && m.ocean) { SF.ui.toast('🌊 Океан — выберите площадку на суше', 'warn'); return; }
    landing = 0.0001;
    view.auto = false;
    if (pending) {
      pending.opts = Object.assign({}, pending.opts, {
        startDir: pickedDir(),
        startTrait: m ? m.trait : null
      });
    }
    spawnCapsule(m);
  }

  /** Капсула уходит с орбиты к выбранной площадке — визуальный «спуск». */
  function spawnCapsule(marker) {
    if (!marker || !markerGroup) return;
    const glowMat = new T.MeshBasicMaterial({
      color: 0xffd9a0, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false
    });
    const g = new T.Group();
    const hull = new T.Mesh(
      new T.CylinderGeometry(0.022, 0.038, 0.12, 10),
      new T.MeshStandardMaterial({ color: 0xe8eef6, roughness: 0.4, metalness: 0.5, flatShading: true })
    );
    hull.position.y = 0.06;
    const glow = new T.Mesh(new T.SphereGeometry(0.075, 12, 10), glowMat);
    glow.position.y = -0.02;
    g.add(hull);
    g.add(glow);
    const dir = marker.dir.clone();
    g.position.copy(dir).multiplyScalar(2.3);
    g.userData.t = 0;
    g.userData.from = dir.clone().multiplyScalar(2.3);
    g.userData.to = dir.clone().multiplyScalar(1.04);
    g.userData.glow = glow;
    markerGroup.add(g);
    capsule = g;
    if (SF.game.audio && SF.game.audio.launch) SF.game.audio.launch();
  }

  /** Отдать GPU-память закрытой сцены: панорама 2048², текстуры планеты и
   *  мип-цепи — это десятки мегабайт, которые нужны только на экране орбиты.
   *  Контекст сохраняем (пересоздание на том же canvas дороже и капризнее),
   *  а сцену собираем заново при следующем open(). */
  function releaseGL() {
    if (scene) {
      scene.traverse((o) => {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach((m) => { if (m && m.dispose) m.dispose(); });
      });
      scene = null;
    }
    cam = null;
    planet = null; skyDome = null; debris = null; station = null; orbitDust = null;
    moons = []; ring = null; ringOuter = null; sun = null;
    markerGroup = null; markers = [];
  }

  function close() {
    running = false;
    landing = 0;
    root.cancelAnimationFrame(raf);
    raf = 0;
    pending = null;
    capsule = null;
    markers = [];
    markerGroup = null;
    const fade = document.getElementById('orbFade');
    if (fade) fade.style.opacity = '0';
    releaseGL();
  }

  function isOpen() { return running; }

  SF.orbit = {
    open, close, isOpen, resize,
    debug: () => ({
      running, landing, raf, spin: view.spin, zoom: view.zoom, pending: !!pending,
      markers: markers.length, picked, pickedDir: pickedDir(), lastPick,
      traits: markers.map((m) => (m.ocean ? 'ocean' : m.trait)),
      extras: {
        sky: !!skyDome, debris: !!debris, station: !!station, dust: !!orbitDust,
        moons: moons.length, rings: (ring ? 1 : 0) + (ringOuter ? 1 : 0),
        sunColor: sun ? '#' + sun.material.color.getHexString() : null
      },
      list: markers.map((m, i) => {
        const w = m.dir.clone();
        if (planet && planet.parent) w.applyQuaternion(planet.parent.quaternion);
        const v = w.clone().project(cam);
        return {
          i, ocean: m.ocean, elev: +m.elev.toFixed(2),
          color: '#' + m.ring.material.color.getHexString(),
          vis: m.mesh.visible, beam: m.beam.visible, on: i === picked,
          sx: Math.round((v.x * 0.5 + 0.5) * root.innerWidth),
          sy: Math.round((-v.y * 0.5 + 0.5) * root.innerHeight)
        };
      })
    })
  };
})(window);
