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
  const BASE_Y = -1.0;
  const WATER_Y = 0.15;
  const FOG_COLOR = new THREE.Color(0x8397b0);   // облачная дымка: неразведанное не «дыра в космос»
  const COAST_FOAM = new THREE.Color(0xdff3ff);  // пена у кромки воды
  const COAST_SAND = new THREE.Color(0xf2e2b8);  // песок у кромки суши

  let scene = null;
  let renderer = null;
  let composer = null;
  let bloomPass = null;
  let fxaaPass = null;

  let terrain = null;
  let terrainGeo = null;
  let waterMesh = null;
  let glowMesh = null;    // свечение токсичных гексов (лава, кислотные разломы)
  let cloudMesh = null;   // облачный слой планеты
  let waterGeo = null;
  let aoHi = 1;           // максимальная высота рельефа: нормирует запечённое AO
  let propGroup = null;
  let unitGroup = null;
  let colonyGroup = null;
  let fxGroup = null;
  let galaxyGroup = null;
  let stars = null;
  let dust = null;
  let dustFar = null;
  let meteors = null;
  let meteorTimer = 0;
  let lastSky = null;   // сведения о последней построенной панораме (для тестов)
  let sunLight = null;
  let hemiLight = null;
  let rimLight = null;
  let atmoGlow = null;
  let atmoHalo = null;
  let nebula = null;
  let sunGlow = null;
  let skyPlanet = null;
  let skyMoon = null;
  let skyRing = null;
  let nebulaKey = '';
  let particlesOn = true;
  let particleKind = 'dust';
  let particleSpeed = 0.3;

  let highlight = null;
  let hoverRing = null;
  let weather = null;
  let envMap = null;
  let envSweep = 0;
  const rangePool = [];
  const targetPool = [];
  const particles = [];
  const tweens = [];
  const _camDir = new THREE.Vector3();
  const _uDir = new THREE.Vector3();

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
  let userQuality = 'auto'; // выбор игрока: auto | high | medium | low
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
    hemiLight = new THREE.HemisphereLight(0xbcd8ff, 0x2c2140, 0.62);
    scene.add(hemiLight);
    // Мягкая подсветка: на глобусе видно и обратную сторону, иначе половина
    // разведанных гексов пропадает в темноте при вращении камеры.
    scene.add(new THREE.AmbientLight(0x44618f, 0.55));
    sunLight = new THREE.DirectionalLight(0xfff2d8, 1.0);
    // Свет и тени масштабируются от радиуса планеты: карта может быть крупной.
    const R0 = H.isGlobe() ? H.GLOBE.R : 6;
    const k = R0 / 5.76;
    sunLight.position.set(16 * k, 26 * k, 12 * k);
    sunLight.castShadow = true;
    // Сцена статична: пересобираем теневую карту только когда реально меняется
    // свет или геометрия (см. shadowDirty). Иначе каждый кадр — второй проход по 91k треугольников.
    sunLight.shadow.autoUpdate = false;
    sunLight.shadow.needsUpdate = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    const sc = sunLight.shadow.camera;
    const sb = R0 * 1.15;
    sc.left = -sb; sc.right = sb; sc.top = sb; sc.bottom = -sb; sc.near = 1; sc.far = R0 * 9;
    sunLight.shadow.bias = -0.0012;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    rimLight = new THREE.DirectionalLight(0x4a78ff, 0.5);
    rimLight.position.set(-14 * k, 9 * k, -16 * k);
    scene.add(rimLight);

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
    buildMeteors();
    buildAtmosphere();
    buildAtmoHalo();
    buildNebula();

    highlight = makeHexRing(1.06, 1.24, 0x59e0ff);
    scene.add(highlight);

    hoverRing = makeHexRing(0.97, 1.05, 0xe8f6ff);
    hoverRing.material.opacity = 0.3;
    scene.add(hoverRing);
    for (let i = 0; i < 72; i++) {
      const q = makeHexDisc(0.9, 0x59e0ff, 0.2);
      q.visible = false;
      scene.add(q);
      rangePool.push(q);
    }
    for (let i = 0; i < 16; i++) {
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

  /* FXAA: дешёвое сглаживание вместо MSAA, когда рендер идёт ниже нативного DPR.
     Без него понижение разрешения превращает кромки гексов в «лесенку». */
  const FXAAShader = {
    uniforms: {
      tDiffuse: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) }
    },
    vertexShader: [
      'varying vec2 vUv;',
      'void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
    ].join('\n'),
    fragmentShader: [
      'uniform sampler2D tDiffuse;',
      'uniform vec2 uRes;',
      'varying vec2 vUv;',
      'void main() {',
      '  vec2 texel = 1.0 / uRes;',
      '  vec3 nw = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * texel).rgb;',
      '  vec3 ne = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * texel).rgb;',
      '  vec3 sw = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * texel).rgb;',
      '  vec3 se = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * texel).rgb;',
      '  vec3 m  = texture2D(tDiffuse, vUv).rgb;',
      '  vec3 lw = vec3(0.299, 0.587, 0.114);',
      '  float lnw = dot(nw, lw), lne = dot(ne, lw), lsw = dot(sw, lw), lse = dot(se, lw), lm = dot(m, lw);',
      '  float lmin = min(lm, min(min(lnw, lne), min(lsw, lse)));',
      '  float lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));',
      '  vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), ((lnw + lsw) - (lne + lse)));',
      '  float reduce = max((lnw + lne + lsw + lse) * 0.03125, 0.0078125);',
      '  float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);',
      '  dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * texel;',
      '  vec3 a = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb',
      '                + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);',
      '  vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb',
      '                           + texture2D(tDiffuse, vUv + dir * 0.5).rgb);',
      '  float lb = dot(b, lw);',
      '  gl_FragColor = vec4((lb < lmin || lb > lmax) ? a : b, 1.0);',
      '}'
    ].join('\n')
  };

  function setupPostProcessing(cam) {
    if (!THREE.EffectComposer || !THREE.RenderPass || !THREE.ShaderPass) return;
    composer = new THREE.EffectComposer(renderer);
    composer.addPass(new THREE.RenderPass(scene, cam));

    bloomPass = null;
    fxaaPass = null;

    if (quality === 2 && THREE.UnrealBloomPass) {
      bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(root.innerWidth, root.innerHeight), 0.24, 0.5, 0.9
      );
      composer.addPass(bloomPass);
    }
    if (quality <= 1) {
      fxaaPass = new THREE.ShaderPass(FXAAShader);
      fxaaPass.uniforms.uRes.value.set(root.innerWidth, root.innerHeight);
      composer.addPass(fxaaPass);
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
    composerLevel = quality;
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
      sizeAttenuation: true, depthWrite: false,
      map: softDot(), alphaTest: 0.02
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
  /* ---------- тема планеты: небо, свет, частицы ---------- */

  const SPACE_THEME = {
    bg: 0x05070f, fog: 0x070b16, dens: 0.011,
    sun: 0xfff2d8, sunI: 1.0,
    hemiSky: 0xa8c8ff, hemiGround: 0x241a33, hemiI: 0.5,
    rim: 0x4a78ff, rimI: 0.5,
    glow: 0x59e0ff, particle: 'dust', pColor: 0xbfe6ff, pSize: 0.06, pSpeed: 0.3
  };

  /** Атмосфера: тонкая светящаяся оболочка над шапкой планеты. */
  function buildAtmosphere() {
    const R = H.GLOBE.R;
    const geo = new THREE.SphereGeometry(R * 1.025, 64, 40);
    // Fresnel: свечение живёт только у лимба, центр диска остаётся чистым.
    // Плоский аддитивный шар давал ровную «молочную» пелену по всей планете.
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0x59e0ff) },
        uOpacity: { value: 0.13 },
        uPower: { value: 3.4 }
      },
      vertexShader: [
        'varying vec3 vN; varying vec3 vV;',
        'void main() {',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vN = normalize(mat3(modelMatrix) * normal);',
        '  vV = normalize(cameraPosition - wp.xyz);',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uColor; uniform float uOpacity; uniform float uPower;',
        'varying vec3 vN; varying vec3 vV;',
        'void main() {',
        '  float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), uPower);',
        '  gl_FragColor = vec4(uColor, f * uOpacity);',
        '}'
      ].join('\n'),
      transparent: true, side: THREE.FrontSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false
    });
    // Совместимость: часть кода (и тесты) читает material.color / .opacity.
    mat.color = mat.uniforms.uColor.value;
    Object.defineProperty(mat, 'opacity', {
      get() { return mat.uniforms.uOpacity.value; },
      set(v) { mat.uniforms.uOpacity.value = v; }
    });

    atmoGlow = new THREE.Mesh(geo, mat);
    atmoGlow.visible = false;
    scene.add(atmoGlow);
  }

  /** Ореол атмосферы вокруг планеты: светящаяся кромка на силуэте шара. */
  function buildAtmoHalo() {
    const R = H.GLOBE.R;
    const geo = new THREE.SphereGeometry(R * 1.06, 48, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x59e0ff, transparent: true, opacity: 0.09, side: THREE.BackSide,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false
    });
    atmoHalo = new THREE.Mesh(geo, mat);
    atmoHalo.visible = false;
    scene.add(atmoHalo);
  }

  /* ---------- панорама: зоны неба с видимой границей ---------- */

  /** Круглая мягкая точка: без текстуры Points рисует квадраты. */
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
    dotTex = new THREE.CanvasTexture(c);
    return dotTex;
  }

  /** Детерминированный ГПСЧ от строки: у каждой планеты своё небо. */
  function seeded(key) {
    let seed = 1;
    for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) >>> 0;
    return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  }

  /** 2–4 зоны неба: у каждой свой оттенок, плотность звёзд и туманность. */
  function skyZones(theme, rnd) {
    const src = [theme.glow, theme.sun, theme.fog, theme.bg];
    const n = 6 + Math.floor(rnd() * 3);   // 6–8 секторов: граница всегда в кадре
    const zones = [];
    for (let i = 0; i < n; i++) {
      const base = new THREE.Color(src[i % src.length]);
      const hsl = {};
      base.getHSL(hsl);
      const hue = (hsl.h + (rnd() - 0.5) * 0.18 + 1) % 1;
      const col = new THREE.Color().setHSL(hue, Math.min(1, 0.35 + rnd() * 0.5), 0.34 + rnd() * 0.26);
      zones.push({
        css: 'rgb(' + Math.round(col.r * 255) + ',' + Math.round(col.g * 255) + ',' + Math.round(col.b * 255) + ')',
        rgb: hexRgb(col.getHex()),
        stars: 160 + Math.floor(rnd() * 340),
        blobs: 3 + Math.floor(rnd() * 4),
        milky: rnd() < 0.45,
        weight: 0.75 + rnd() * 0.5
      });
    }
    const sum = zones.reduce((a, z) => a + z.weight, 0);
    zones.forEach((z) => { z.w = z.weight / sum; });
    return zones;
  }

  /**
   * Панорама миссии: тёмный космос, зоны-сектора с разными оттенками,
   * на стыках — светящаяся граница. При вращении карты видно, где кончается
   * один фон и начинается другой.
   */
  function skyTexture(key, theme, opts) {
    opts = opts || {};
    const dim = opts.dim || 1;                       // орбита смотрит в упор: гасим облака
    const w = opts.w || 2048, h = Math.round(w / 2);
    const A = (v) => Math.min(1, v * dim).toFixed(2);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const rnd = seeded(key);
    const zones = skyZones(theme, rnd);

    // базовый вертикальный градиент: к «горизонту» чуть светлее
    const base = g.createLinearGradient(0, 0, 0, h);
    base.addColorStop(0, '#010208');
    base.addColorStop(0.3, '#02030a');
    base.addColorStop(0.5, '#040610');
    base.addColorStop(0.7, '#02030a');
    base.addColorStop(1, '#010106');
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);

    // границы зон по долготе
    let x = rnd() * w;
    const seams = [];
    zones.forEach((z) => {
      z.x0 = x;
      z.x1 = x + z.w * w;
      seams.push(z.x1 % w);
      x = z.x1;
    });

    const band = (z) => {
      const bw = z.x1 - z.x0;
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, 'rgba(' + z.rgb + ',' + A(0.03) + ')');
      grd.addColorStop(0.3, 'rgba(' + z.rgb + ',' + A(0.07) + ')');
      grd.addColorStop(0.5, 'rgba(' + z.rgb + ',' + A(0.12) + ')');
      grd.addColorStop(0.7, 'rgba(' + z.rgb + ',' + A(0.07) + ')');
      grd.addColorStop(1, 'rgba(' + z.rgb + ',' + A(0.03) + ')');
      // рисуем с запасом по обе стороны — так шов на стыке -w..0 и w..2w не рвётся
      for (let k = -1; k <= 1; k++) {
        g.fillStyle = grd;
        g.fillRect(z.x0 + k * w, 0, bw, h);
      }
    };
    zones.forEach(band);

    // туманности внутри своих зон (клип по полосе)
    zones.forEach((z) => {
      for (let k = -1; k <= 1; k++) {
        g.save();
        g.beginPath();
        g.rect(z.x0 + k * w, 0, z.x1 - z.x0, h);
        g.clip();
        for (let i = 0; i < z.blobs; i++) {
          const cx = z.x0 + k * w + rnd() * (z.x1 - z.x0);
          const cy = 90 + rnd() * (h - 180);
          const r = 90 + rnd() * 200;
          const a = 0.3 + rnd() * 0.4;
          const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
          grd.addColorStop(0, 'rgba(' + z.rgb + ',' + A(a) + ')');
          grd.addColorStop(0.45, 'rgba(' + z.rgb + ',' + A(a * 0.4) + ')');
          grd.addColorStop(1, 'rgba(' + z.rgb + ',0)');
          g.fillStyle = grd;
          g.fillRect(cx - r, cy - r, r * 2, r * 2);
          // тёмная прожилка поверх облака — объём и «волокнистость»
          g.save();
          g.globalCompositeOperation = 'destination-out';
          for (let d = 0; d < 3; d++) {
            const dx = cx + (rnd() - 0.5) * r, dy = cy + (rnd() - 0.5) * r * 0.5;
            const dr = r * (0.18 + rnd() * 0.3);
            const dg = g.createRadialGradient(dx, dy, 0, dx, dy, dr);
            dg.addColorStop(0, 'rgba(0,0,0,' + A(0.2 + rnd() * 0.3) + ')');
            dg.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = dg;
            g.fillRect(dx - dr, dy - dr, dr * 2, dr * 2);
          }
          g.restore();
        }
        if (z.milky) {
          g.save();
          g.translate(z.x0 + k * w + (z.x1 - z.x0) / 2, h * 0.42);
          g.rotate(-0.26);
          const mb = g.createLinearGradient(0, -60, 0, 60);
          mb.addColorStop(0, 'rgba(' + z.rgb + ',0)');
          mb.addColorStop(0.5, 'rgba(' + z.rgb + ',' + A(0.11) + ')');
          mb.addColorStop(1, 'rgba(' + z.rgb + ',0)');
          g.fillStyle = mb;
          g.fillRect(-(z.x1 - z.x0), -60, (z.x1 - z.x0) * 2, 120);
          g.restore();
        }
        g.restore();
      }
    });

    // звёзды: плотность своя у каждой зоны
    zones.forEach((z) => {
      for (let i = 0; i < z.stars; i++) {
        const sx = z.x0 + rnd() * (z.x1 - z.x0);
        const sy = rnd() * h;
        const a = 0.3 + rnd() * 0.7;
        const r = rnd() < 0.88 ? 0.8 : 1.7;
        g.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
        g.fillRect(sx % w, sy, r, r);
        if (r > 1.5) {
          // крестовина у ярких звёзд
          g.fillStyle = 'rgba(255,255,255,' + (a * 0.35).toFixed(2) + ')';
          g.fillRect((sx % w) - 3, sy + 0.5, 7, 0.8);
          g.fillRect((sx % w) + 0.5, sy - 3, 0.8, 7);
        }
      }
    });

    // шов между зонами: тонкая яркая линия + широкое свечение
    seams.forEach((sx, i) => {
      const a = zones[i];
      const b = zones[(i + 1) % zones.length];
      const mix = 'rgba(' + a.rgb + ',';
      const mixB = 'rgba(' + b.rgb + ',';
      g.save();
      g.globalCompositeOperation = 'lighter';
      // мягкое свечение по обе стороны
      const glow = g.createLinearGradient(sx - 70, 0, sx + 70, 0);
      glow.addColorStop(0, mixB + '0)');
      glow.addColorStop(0.4, mixB + A(0.16) + ')');
      glow.addColorStop(0.5, mix + A(0.34) + ')');
      glow.addColorStop(0.6, mix + A(0.16) + ')');
      glow.addColorStop(1, mix + '0)');
      g.fillStyle = glow;
      g.fillRect(sx - 90 * (w / 2048), 0, 180 * (w / 2048), h);
      // ядро шва
      const core = g.createLinearGradient(sx - 4, 0, sx + 4, 0);
      core.addColorStop(0, mix + '0)');
      core.addColorStop(0.5, 'rgba(255,255,255,' + A(0.55) + ')');
      core.addColorStop(1, mix + '0)');
      g.fillStyle = core;
      g.fillRect(sx - 4, 0, 8, h);
      // маяки вдоль границы: читается как рубеж сектора
      for (let by = 40 * (h / 1024); by < h; by += 74 * (h / 1024)) {
        const r = 1.6 + (by % 3 === 0 ? 0.8 : 0);
        const bg = g.createRadialGradient(sx, by, 0, sx, by, r * 4);
        bg.addColorStop(0, 'rgba(255,255,255,' + A(0.85) + ')');
        bg.addColorStop(0.4, mixB + A(0.3) + ')');
        bg.addColorStop(1, mixB + '0)');
        g.fillStyle = bg;
        g.fillRect(sx - r * 4, by - r * 4, r * 8, r * 8);
      }
      g.restore();
    });

    lastSky = {
      key,
      zones: zones.length,
      seams: seams.map((v) => +(v / w).toFixed(3)),
      palette: zones.map((z) => z.rgb),
      stars: zones.reduce((a, z) => a + z.stars, 0)
    };
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.anisotropy = 4;
    return tex;
  }

  function buildNebula() {
    const geo = new THREE.SphereGeometry(420, 40, 24);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
    nebula = new THREE.Mesh(geo, mat);
    nebula.renderOrder = -10;
    scene.add(nebula);
  }

  /** Применить тему планеты (или космос, если темы нет). */
  function applyTheme(sky) {
    const t = sky || SPACE_THEME;
    if (scene.background) scene.background.set(t.bg);
    if (scene.fog) { scene.fog.color.set(t.fog); scene.fog.density = t.dens; }
    if (sunLight) { sunLight.color.set(t.sun); sunLight.intensity = t.sunI; }
    if (hemiLight) {
      hemiLight.color.set(t.hemiSky);
      hemiLight.groundColor.set(t.hemiGround);
      hemiLight.intensity = t.hemiI;
    }
    if (rimLight) { rimLight.color.set(t.rim); rimLight.intensity = t.rimI; }
    if (atmoGlow) {
      atmoGlow.material.uniforms.uColor.value.set(t.glow);
      atmoGlow.material.uniforms.uOpacity.value = t.particle === 'none' ? 0.07 : 0.2;
    }
    if (dust) {
      dust.material.color.set(t.pColor);
      dust.material.size = t.pSize;
    }
    particleKind = t.particle || 'dust';
    particleSpeed = t.pSpeed || 0.3;
    particlesOn = particleKind !== 'none';
    if (dust) dust.visible = particlesOn && mode === 'mission';
    if (dustFar) {
      dustFar.visible = particlesOn && mode === 'mission';
      dustFar.material.color.set(t.pColor);
    }

    if (atmoHalo) {
      atmoHalo.material.color.set(t.glow);
      atmoHalo.material.opacity = t.particle === 'none' ? 0.07 : 0.18;
    }
    if (sunGlow) sunGlow.material.color.set(t.sun);

    // панорама пересобирается только при смене планеты
    const key = t.bg + ':' + t.glow + ':' + t.sun + ':' + t.fog;
    if (nebula && key !== nebulaKey) {
      nebulaKey = key;
      if (nebula.material.map) nebula.material.map.dispose();
      nebula.material.map = skyTexture(key, t);
      nebula.material.needsUpdate = true;
    }
    // дальний мир: у каждой планеты своя «соседка» на горизонте
    const far = t.distant || {};
    if (skyPlanet) {
      skyPlanet.visible = far.show !== false;
      skyPlanet.material.color.set(far.color || t.glow);
      skyPlanet.material.emissive.set(far.emissive || t.fog);
      const s = far.size || 17;
      skyPlanet.scale.setScalar(s / 17);
    }
    if (skyRing) {
      skyRing.visible = !!far.ring;
      skyRing.material.color.set(far.ringColor || t.glow);
      skyRing.material.opacity = far.ring ? 0.16 : 0;
    }
    if (skyMoon) {
      skyMoon.visible = far.moon !== false;
      skyMoon.material.color.set(far.moonColor || t.sun);
      skyMoon.scale.setScalar((far.moonSize || 4) / 4);
    }
    if (sunGlow) sunGlow.scale.setScalar((far.sunSize || 26) / 26);
  }

  function hexRgb(hex) {
    return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].join(',');
  }

  /** Тема текущей миссии. */
  function applyPlanetTheme(state) {
    const id = state && (state.planetId || (state.planet && state.planet.id));
    const def = id && SF.PLANETS ? SF.PLANETS.find((p) => p.id === id) : null;
    applyTheme(def && def.sky);
    if (atmoGlow) atmoGlow.visible = mode === 'mission';
  }

  function buildSkybox() {
    skyPlanet = new THREE.Mesh(
      new THREE.SphereGeometry(17, 40, 28),
      new THREE.MeshStandardMaterial({
        color: 0x2f4f8f, roughness: 0.95, metalness: 0.0,
        emissive: new THREE.Color(0x0d1d3d), emissiveIntensity: 0.9, fog: false
      })
    );
    skyPlanet.position.set(-52, 24, -128);
    scene.add(skyPlanet);

    skyRing = new THREE.Mesh(
      new THREE.RingGeometry(23, 33, 72),
      new THREE.MeshBasicMaterial({ color: 0x9cc4ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, fog: false })
    );
    skyRing.position.copy(skyPlanet.position);
    skyRing.rotation.x = Math.PI / 2.6;
    skyRing.rotation.z = 0.4;
    scene.add(skyRing);

    skyMoon = new THREE.Mesh(
      new THREE.SphereGeometry(4, 20, 14),
      new THREE.MeshStandardMaterial({ color: 0xc8c2b4, roughness: 1, emissive: new THREE.Color(0x1a1712), emissiveIntensity: 0.6, fog: false })
    );
    skyMoon.position.set(44, 26, -112);
    scene.add(skyMoon);

    // местное солнце: яркая точка с ореолом
    const glowTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.22, 'rgba(255,255,255,0.85)');
      grd.addColorStop(0.55, 'rgba(255,255,255,0.22)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xfff2d8, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    }));
    sunGlow.scale.set(26, 26, 1);
    sunGlow.position.set(88, 62, -150);
    scene.add(sunGlow);
  }

  function buildDust() {
    const N = 260;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    // На глобусе частицы висят сферой вокруг планеты, а не плоским слоем.
    const R = H.isGlobe() ? H.GLOBE.R : 0;
    for (let i = 0; i < N; i++) {
      if (R) {
        const a = Math.random() * Math.PI * 2;
        const b = Math.acos(2 * Math.random() - 1);
        const r = R * (1.01 + Math.random() * 0.22);
        pos[i * 3] = Math.sin(b) * Math.cos(a) * r;
        pos[i * 3 + 1] = Math.cos(b) * r;
        pos[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
      } else {
        pos[i * 3] = (Math.random() - 0.5) * 26;
        pos[i * 3 + 1] = Math.random() * 8;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 26;
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    // своя скорость у каждой частицы: облако не вращается монолитом
    g.userData.speed = Array.from({ length: N }, () => 0.35 + Math.random() * 0.9);
    g.userData.phase = Array.from({ length: N }, () => Math.random() * Math.PI * 2);
    dust = new THREE.Points(g, new THREE.PointsMaterial({
      color: 0xbfe6ff, size: 0.085, map: softDot(), transparent: true, opacity: 0.62,
      depthWrite: false, alphaTest: 0.02
    }));
    dust.visible = false;
    scene.add(dust);

    // дальний слой: крупнее и медленнее — даёт параллакс
    const N2 = 180;
    const g2 = new THREE.BufferGeometry();
    const pos2 = new Float32Array(N2 * 3);
    for (let i = 0; i < N2; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(2 * Math.random() - 1);
      const r = R ? R * (1.6 + Math.random() * 0.9) : 24;
      pos2[i * 3] = Math.sin(b) * Math.cos(a) * r;
      pos2[i * 3 + 1] = Math.cos(b) * r;
      pos2[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
    }
    g2.setAttribute('position', new THREE.BufferAttribute(pos2, 3));
    dustFar = new THREE.Points(g2, new THREE.PointsMaterial({
      color: 0xcfe6ff, size: R ? 0.3 : 0.18, map: softDot(), transparent: true,
      opacity: 0.4, depthWrite: false, alphaTest: 0.02
    }));
    dustFar.visible = false;
    scene.add(dustFar);
  }

  /** Падающие звёзды: редкие яркие штрихи на фоне. */
  function buildMeteors() {
    const tex = (() => {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 8;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 64, 0);
      grd.addColorStop(0, 'rgba(255,255,255,0)');
      grd.addColorStop(0.75, 'rgba(210,235,255,0.75)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 8);
      return new THREE.CanvasTexture(c);
    })();
    meteors = [];
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, color: 0xdcefff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      }));
      sp.scale.set(14, 0.7, 1);
      sp.visible = false;
      sp.userData = { life: 0, ttl: 0, from: new THREE.Vector3(), dir: new THREE.Vector3() };
      scene.add(sp);
      meteors.push(sp);
    }
  }

  /* ================= геометрия ландшафта ================= */

  const UP = new THREE.Vector3(0, 1, 0);
  const _tmpV = new THREE.Vector3();
  const _tmpQ = new THREE.Quaternion();

  /** Высота поверхности тайла над сферой. */
  function tileTopY(tile) {
    return TILES[tile.type].h * 0.85 + (tile.elev || 0);
  }

  /** Углы тайла, дополненные до 6: у пятиугольников последний дублируется. */
  function corners6(col) {
    const cs = H.globeCorners(col);
    if (cs.length === 6) return cs;
    const out = cs.slice();
    while (out.length < 6) out.push(out[out.length - 1]);
    return out;
  }

  /** Точка на поверхности планеты: центр гекса на высоте h. */
  function tilePoint(col, h, out) {
    const c = H.globeCenter(col);
    const r = H.GLOBE.R + (h || 0);
    return (out || new THREE.Vector3()).set(c[0] * r, c[1] * r, c[2] * r);
  }

  /** Поставить объект на гекс и развернуть «вверх» по нормали планеты. */
  const _qYaw = new THREE.Quaternion();

  /** Пометить объект гексом: по этой метке пикинг понимает, во что попал луч. */
  function tagTile(obj, tile) {
    if (obj && obj.userData && tile) obj.userData.pick = { col: tile.col, row: tile.row };
    return obj;
  }

  function placeOnTile(obj, tile, h) {
    const c = H.globeCenter(tile.col);
    const r = H.GLOBE.R + (h || 0);
    obj.position.set(c[0] * r, c[1] * r, c[2] * r);
    obj.quaternion.setFromUnitVectors(UP, _tmpV.set(c[0], c[1], c[2]));
    if (obj.userData) obj.userData.baseQuat = obj.quaternion.clone();
  }

  /** Развернуть объект вокруг его ЛОКАЛЬНОЙ вертикали.
   *  Писать obj.rotation.y нельзя: это пересобирает кватернион из Эйлера
   *  и рушит ориентацию по нормали планеты (юниты ложились плашмя). */
  function applyYaw(obj, yaw) {
    const bq = obj.userData && obj.userData.baseQuat;
    if (!bq) { obj.rotation.y = yaw; return; }
    obj.quaternion.copy(bq).multiply(_qYaw.setFromAxisAngle(UP, yaw));
  }

  /**
   * 19 вершин тайла (центр, 6 верхних, 6 верхних-дублей, 6 нижних) на сфере.
   * Пишем прямо в Float32Array: буфер один и тот же при сборке и при обновлении.
   */
  function writeTileVerts(arr, off, t, topH, baseH) {
    const c = H.globeCenter(t.col);
    const cs = corners6(t.col);
    const R = H.GLOBE.R;
    const rt = R + topH, rb = R + baseH;
    arr[off] = c[0] * rt; arr[off + 1] = c[1] * rt; arr[off + 2] = c[2] * rt;
    for (let k = 0; k < 6; k++) {
      const q = cs[k];
      let j = off + (1 + k) * 3;
      arr[j] = q[0] * rt; arr[j + 1] = q[1] * rt; arr[j + 2] = q[2] * rt;
      j = off + (7 + k) * 3;
      arr[j] = q[0] * rt; arr[j + 1] = q[1] * rt; arr[j + 2] = q[2] * rt;
      j = off + (13 + k) * 3;
      arr[j] = q[0] * rb; arr[j + 1] = q[1] * rb; arr[j + 2] = q[2] * rb;
    }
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
      const v = i * VERTS_PER_TILE;
      // верхние и боковые вершины дублируются: у граней разные нормали,
      // иначе на стыке появляется тёмная фаска — «сетка» становится видна.
      writeTileVerts(positions, v * 3, t, tileTopY(t), BASE_Y);

      for (let k = 0; k < 6; k++) {
        const nk = (k + 1) % 6;
        indices.push(v, v + 1 + nk, v + 1 + k);          // верх
        indices.push(v + 7 + k, v + 13 + nk, v + 13 + k); // бок 1
        indices.push(v + 7 + k, v + 7 + nk, v + 13 + nk); // бок 2
      }
    }

    aoHi = 0.001;
    for (let i = 0; i < N; i++) aoHi = Math.max(aoHi, tileTopY(state.tiles[i]));

    terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.setIndex(indices);
    fixWinding(terrainGeo);
    terrainGeo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.95, metalness: 0.02, flatShading: false
    });
    if (!crustCore) {
      crustCore = new THREE.Mesh(
        new THREE.SphereGeometry(H.GLOBE.R - 0.06, 64, 48),
        new THREE.MeshStandardMaterial({ color: 0x27313f, roughness: 0.95, metalness: 0.05 })
      );
      crustCore.receiveShadow = true;
      scene.add(crustCore);
    }
    terrain = new THREE.Mesh(terrainGeo, mat);
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    scene.add(terrain);

    rebuildBaseCache(state);
    fogAmt = new Float32Array(N);
    fogTarget = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      fogAmt[i] = fogValue(state.fog[i], i);
      fogTarget[i] = fogAmt[i];
      writeTileColor(state, i);
    }
    terrainGeo.attributes.color.needsUpdate = true;

    buildWater(state);
  }

  /** Перезаписать цвета вершин одного тайла (с учётом тумана). */
  /**
   * Плотность облачной дымки: 0 — видно всё, 0.85 — сплошные облака.
   * Небольшая вариация по индексу гекса, чтобы неразведанная часть планеты
   * выглядела как облачный покров, а не как ровное серое пятно.
   */
  function fogValue(fog, i) {
    if (fog === 2) return 0;
    const n = Math.sin(i * 12.9898) * 43758.5453;
    const jitter = (n - Math.floor(n)) - 0.5;
    if (fog === 1) return 0.26 + jitter * 0.1;
    return 0.82 + jitter * 0.12;
  }

  /**
   * Обход вершин задан индексами «как для плоской карты»: на шаре половина
   * граней смотрит внутрь и отбраковывается — верх гекса становится дырой,
   * сквозь которую видно нутро планеты. Разворачиваем каждый треугольник,
   * у которого нормаль смотрит к центру шара.
   */
  function fixWinding(geo) {
    const idx = geo.index;
    if (!idx) return;
    const pos = geo.attributes.position;
    const arr = idx.array;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const ab = new THREE.Vector3(), ac = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < arr.length; i += 3) {
      a.fromBufferAttribute(pos, arr[i]);
      b.fromBufferAttribute(pos, arr[i + 1]);
      c.fromBufferAttribute(pos, arr[i + 2]);
      n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
      if (n.dot(a.add(b).add(c)) < 0) {
        const t = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = t;
      }
    }
    idx.needsUpdate = true;
  }

  const _isWater = (t) => !!(TILES[t.type] && TILES[t.type].water);

  /** Гекс граничит с водой другого типа — рисуем пену/песок на стыке. */
  function coastFlags(state, t) {
    let water = false;
    let land = false;
    H.neighbors(t.col, t.row).forEach((p) => {
      const n = SF.state.tileAt(state, p.col, p.row);
      if (!n) return;
      if (_isWater(n)) water = true; else land = true;
    });
    return { water, land };
  }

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
    const water = _isWater(t);
    const coast = coastFlags(state, t);

    // Берег: пена у воды, светлый песок у суши. Читаемость карты без лишней геометрии.
    if (water && coast.land) {
      base.lerp(COAST_FOAM, 0.34);
      rim.lerp(COAST_FOAM, 0.2);
    } else if (!water && coast.water) {
      base.lerp(COAST_SAND, 0.22);
      rim.lerp(COAST_SAND, 0.12);
    }

    // Центр гекса: у кратера — тёмная чаша, у жилы — блеск кристаллов.
    const center = base.clone();
    if (t.type === 'crater') center.multiplyScalar(0.82);
    else if (t.type === 'vein') center.offsetHSL(0.02, 0.05, 0.06);
    else if (t.type === 'biome') center.offsetHSL(0.01, 0.04, 0.02);

    // Запечённое AO: гребень гекса светлее, стенки темнее, подошва — в тени.
    // Даёт объём без SSAO и без единого лишнего сэмпла в кадре.
    const tileAo = 0.86 + 0.14 * Math.min(1, Math.max(0, tileTopY(t) / (aoHi || 1)));
    const put = (vi, color, ao) => {
      tmp.copy(color).lerp(FOG_COLOR, fog);
      const k = ao * tileAo;
      colAttr.setXYZ(vi, tmp.r * k, tmp.g * k, tmp.b * k);
    };

    put(v, center, 1);
    for (let k = 0; k < 6; k++) {
      put(v + 1 + k, rim, 0.95);   // кромка верхней грани
      put(v + 7 + k, rim, 0.62);   // верх стенки
      put(v + 13 + k, rim, 0.34);  // подошва, самая тёмная
    }
  }

  /** Обновить высоту тайла после терраформирования. */
  function refreshTile(state, tile) {
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
    const i = SF.state.idx(tile.col, tile.row);
    const corners = H.corners(CONFIG.HEX * CONFIG.HEX_GAP);
    const pos = terrainGeo.attributes.position;
    const v = i * VERTS_PER_TILE;
    writeTileVerts(pos.array, v * 3, tile, tileTopY(tile), BASE_Y);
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
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
    const corners = H.corners(CONFIG.HEX * CONFIG.HEX_GAP);
    const pos = terrainGeo.attributes.position;
    for (let i = 0; i < state.tiles.length; i++) {
      const t = state.tiles[i];
      writeTileVerts(pos.array, i * VERTS_PER_TILE * 3, t, tileTopY(t), BASE_Y);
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
    if (glowMesh) {
      scene.remove(glowMesh);
      glowMesh.geometry.dispose();
      glowMesh.material.dispose();
      glowMesh = null;
    }
    if (cloudMesh) {
      scene.remove(cloudMesh);
      cloudMesh.geometry.dispose();
      if (cloudMesh.material.map) cloudMesh.material.map.dispose();
      cloudMesh.material.dispose();
      cloudMesh = null;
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
      const c = H.globeCenter(t.col);
      const cs = corners6(t.col);
      const rw = H.GLOBE.R + WATER_Y;
      const v = i * 7;
      pos[v * 3] = c[0] * rw; pos[v * 3 + 1] = c[1] * rw; pos[v * 3 + 2] = c[2] * rw;
      for (let k = 0; k < 6; k++) {
        pos[(v + 1 + k) * 3] = cs[k][0] * rw;
        pos[(v + 1 + k) * 3 + 1] = cs[k][1] * rw;
        pos[(v + 1 + k) * 3 + 2] = cs[k][2] * rw;
      }
      for (let k = 0; k < 6; k++) idxs.push(v, v + 1 + ((k + 1) % 6), v + 1 + k);
    });
    waterGeo = new THREE.BufferGeometry();
    waterGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    waterGeo.userData.base = pos.slice();   // рябь считается от исходного радиуса
    waterGeo.setIndex(idxs);
    fixWinding(waterGeo);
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

  /* ================= свечение и облака ================= */

  /** Токсичные гексы светятся: лава и кислотные разломы видны с орбиты. */
  function buildGlow(state) {
    if (glowMesh) return;
    const hot = state.tiles.filter((t) => t.type === 'toxic');
    if (!hot.length) return;
    const pos = new Float32Array(hot.length * 7 * 3);
    const idxs = [];
    hot.forEach((t, i) => {
      const c = H.globeCenter(t.col);
      const cs = corners6(t.col);
      const rw = H.GLOBE.R + WATER_Y + 0.006;
      const v = i * 7;
      pos[v * 3] = c[0] * rw; pos[v * 3 + 1] = c[1] * rw; pos[v * 3 + 2] = c[2] * rw;
      for (let k = 0; k < 6; k++) {
        pos[(v + 1 + k) * 3] = cs[k][0] * rw;
        pos[(v + 1 + k) * 3 + 1] = cs[k][1] * rw;
        pos[(v + 1 + k) * 3 + 2] = cs[k][2] * rw;
      }
      for (let k = 0; k < 6; k++) idxs.push(v, v + 1 + ((k + 1) % 6), v + 1 + k);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idxs);
    fixWinding(geo);
    geo.computeVertexNormals();
    glowMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xff5a1a, transparent: true, opacity: 0.1,
      depthWrite: false, blending: THREE.AdditiveBlending
    }));
    scene.add(glowMesh);
  }

  /** Облачный слой: процедурная текстура, медленно плывёт над картой. */
  function makeCloudTexture() {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const g = c.getContext('2d');
    for (let i = 0; i < 110; i++) {
      const x = Math.random() * 1024;
      const y = Math.random() * 512;
      const r = 22 + Math.random() * 62;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.62)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  function buildClouds() {
    if (cloudMesh) return;
    const geo = new THREE.SphereGeometry(H.GLOBE.R + 0.6, 48, 32);
    const mat = new THREE.MeshBasicMaterial({
      map: makeCloudTexture(), transparent: true, opacity: 0.13,
      depthWrite: false, color: 0xdfefff
    });
    cloudMesh = new THREE.Mesh(geo, mat);
    cloudMesh.visible = quality >= 1;
    scene.add(cloudMesh);
  }

  /* ================= декор ================= */

  let crustCore = null;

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
      const h = tileTopY(t);
      const seed = ((t.col * 73856093) ^ (t.row * 19349663)) >>> 0;
      const rnd = (n) => (((seed + n * 374761393) * 2654435761) >>> 0) / 4294967296;

      // локальный базис тайла: пропсы сажаем в касательной плоскости
      const nc = H.globeCenter(t.col);
      const up = new THREE.Vector3(nc[0], nc[1], nc[2]);
      const ref = Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tu = new THREE.Vector3().crossVectors(up, ref).normalize();
      const tw = new THREE.Vector3().crossVectors(tu, up).normalize();
      const base = up.clone().multiplyScalar(H.GLOBE.R + h);
      const quat = new THREE.Quaternion().setFromUnitVectors(UP, up);

      const push = (kind, count, spread, smin, smax) => {
        for (let i2 = 0; i2 < count; i2++) {
          const ox = (rnd(i2 * 3 + 1) - 0.5) * spread;
          const oz = (rnd(i2 * 3 + 2) - 0.5) * spread;
          buckets[kind].push({
            x: base.x + tu.x * ox + tw.x * oz,
            y: base.y + tu.y * ox + tw.y * oz,
            z: base.z + tu.z * ox + tw.z * oz,
            ux: up.x, uy: up.y, uz: up.z, q: quat,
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
        dummy.position.set(p.x + p.ux * lift, p.y + p.uy * lift, p.z + p.uz * lift);
        dummy.quaternion.copy(p.q).multiply(_tmpQ.setFromAxisAngle(UP, p.rot));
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
      fogTarget[i] = fogValue(state.fog[i], i);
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

  /* ---------- номер очереди хода ---------- */

  const orderTexCache = {};

  function orderTexture(n) {
    if (orderTexCache[n]) return orderTexCache[n];
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(8,16,26,0.88)';
    g.beginPath();
    g.arc(32, 32, 29, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#8fe8ff';
    g.lineWidth = 4;
    g.stroke();
    g.fillStyle = '#eaf8ff';
    g.font = 'bold 38px system-ui, -apple-system, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(n > 9 ? '9+' : String(n), 32, 35);
    const tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    orderTexCache[n] = tex;
    return tex;
  }

  /** Залитый гекс + яркая кромка: подсветку видно даже на светлом песке. */
  function makeHexDisc(radius, color, opacity) {
    const geo = new THREE.CircleGeometry(radius * 0.9, 6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(Math.PI / 6);
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: Math.min(0.6, opacity * 1.7),
      depthWrite: false, side: THREE.DoubleSide
    });
    const m = new THREE.Mesh(geo, mat);
    const edge = new THREE.RingGeometry(radius * 0.85, radius, 6, 1);
    edge.rotateX(-Math.PI / 2);
    edge.rotateY(Math.PI / 6);
    const em = new THREE.Mesh(edge, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide
    }));
    em.renderOrder = 8;
    m.add(em);
    m.visible = false;
    m.renderOrder = 7;
    m.userData.outline = true;
    return m;
  }

  function setSelection(state, tile) {
    if (!tile) { highlight.visible = false; clearRange(); return; }
    placeOnTile(highlight, tile, tileTopY(tile) + 0.06);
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
      placeOnTile(q, t, tileTopY(t) + 0.04);
      q.visible = true;
    });
  }

  /** Кольцо под курсором: подсветка гекса до клика. */
  function setHover(tile) {
    if (!hoverRing) return;
    if (!tile || mode !== 'mission') { hoverRing.visible = false; return; }
    placeOnTile(hoverRing, tile, tileTopY(tile) + 0.05);
    hoverRing.visible = true;
  }

  /** Экранные координаты гекса — для всплывающих чисел. */
  function tileToScreen(col, row) {
    const cam = SF.camera && SF.camera.camera;
    if (!cam) return null;
    const c = H.globeCenter(col);
    const r = H.GLOBE.R + (tileTopY({ type: 'rock' }) || 0) + 0.55;
    _pc.set(c[0] * r, c[1] * r, c[2] * r).project(cam);
    if (_pc.z > 1) return null;
    return {
      x: (_pc.x * 0.5 + 0.5) * root.innerWidth,
      y: (-_pc.y * 0.5 + 0.5) * root.innerHeight
    };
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
      placeOnTile(q, t, tileTopY(t) + 0.05);
      q.visible = true;
    });
  }

  const MOVE_COLORS = [0x7dff9a, 0x59e0ff, 0xb98cff, 0xffb45c];

  /**
   * Подсветить гексы, куда может дойти юнит.
   * buildSet — гексы, где можно строить (жёлтая заливка под ногами строителя).
   */
  function setMoveRange(state, unit, buildSet) {
    clearRange();
    if (!unit) return;
    const reach = SF.state.reachableTiles(state, unit);
    let i = 0;
    reach.forEach((steps, idx) => {
      const q = rangePool[i++];
      if (!q) return;
      const t = state.tiles[idx];
      if (!t) return;
      placeOnTile(q, t, tileTopY(t) + 0.04);
      q.visible = true;
      q.material.color.set(MOVE_COLORS[Math.min(steps - 1, MOVE_COLORS.length - 1)]);
      q.material.opacity = 0.26;
      q.userData.pulse = steps;
    });
    if (buildSet && buildSet.size) {
      buildSet.forEach((idx) => {
        if (reach.has(idx)) return;
        const q = rangePool[i++];
        if (!q) return;
        const t = state.tiles[idx];
        if (!t) return;
        placeOnTile(q, t, tileTopY(t) + 0.03);
        q.visible = true;
        q.material.color.set(0xffd166);
        q.material.opacity = 0.15;
        q.userData.pulse = 0;
      });
    }
  }

  /* ================= юниты ================= */

  /** Корабль-матка: низкополигональный шаттл с куполом, дюзами и эскортом. */
  function makeShip(color, accent, withDrones) {
    const g = new THREE.Group();
    const hull = unitMat(color, { roughness: 0.55, metalness: 0.45 });
    // Верхний этаж подкрашен цветом команды — корабль читается «свой/чужой».
    const hullTint = unitMat(new THREE.Color(color).lerp(new THREE.Color(accent), 0.42), { roughness: 0.55, metalness: 0.45 });
    const dark = unitMat(PAL.dark, { roughness: 0.6, metalness: 0.5 });
    const steel = unitMat(PAL.steel, { roughness: 0.5, metalness: 0.6 });
    const acc = unitMat(accent, { roughness: 0.35, metalness: 0.7, emissive: new THREE.Color(accent).multiplyScalar(0.28) });
    const glow = new THREE.MeshBasicMaterial({ color: accent });

    // Опоры шасси
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = tubeMesh(0.018, 0.026, 0.3, steel, 6);
      leg.position.set(Math.cos(a) * 0.22, 0.15, Math.sin(a) * 0.22);
      leg.rotation.z = Math.cos(a) * 0.2;
      leg.rotation.x = -Math.sin(a) * 0.2;
      g.add(leg);
      const foot = roundSlab(0.085, 0.085, 0.025, 0.012, dark);
      foot.position.set(Math.cos(a) * 0.27, 0.005, Math.sin(a) * 0.27);
      g.add(foot);
    }

    // Корпус: три гексагональных «этажа»
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.31, 0.1, 6), acc);
    deck.position.y = 0.3; deck.castShadow = true; g.add(deck);

    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.15, 6), hull);
    lower.position.y = 0.41; lower.rotation.y = Math.PI / 6; lower.castShadow = true; g.add(lower);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.29, 0.14, 6), hullTint);
    upper.position.y = 0.55; upper.rotation.y = Math.PI / 6; upper.castShadow = true; g.add(upper);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 6), acc);
    collar.position.y = 0.63; collar.rotation.y = Math.PI / 6; g.add(collar);

    // Рубка: бирюзовое стекло спереди
    const canopyMat = unitMat(PAL.teal, { roughness: 0.2, metalness: 0.15, transparent: true, opacity: 0.6, flatShading: true });
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), canopyMat);
    canopy.position.set(0, 0.58, 0.09); canopy.scale.set(1, 0.85, 1); g.add(canopy);
    const canopyRim = ringMesh(0.1, 0.01, dark);
    canopyRim.rotation.x = Math.PI / 2;
    canopyRim.position.set(0, 0.585, 0.09); g.add(canopyRim);
    const cockpit = ballMesh(0.035, glow);
    cockpit.position.set(0, 0.62, 0.13); g.add(cockpit);

    // Крылья и законцовки
    [-1, 1].forEach((sx) => {
      const wing = roundSlab(0.3, 0.16, 0.045, 0.02, hull);
      wing.position.set(sx * 0.31, 0.44, -0.02);
      wing.rotation.z = sx * 0.16;
      g.add(wing);
      const tip = roundSlab(0.05, 0.11, 0.07, 0.012, acc);
      tip.position.set(sx * 0.45, 0.47, -0.02);
      g.add(tip);
    });

    // Дюзы с соплами
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const x = Math.cos(a) * 0.24, z = Math.sin(a) * 0.24;
      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.26, 8), steel);
      nacelle.position.set(x, 0.42, z); nacelle.castShadow = true; g.add(nacelle);
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.036, 0.05, 8), acc);
      nozzle.position.set(x, 0.28, z); g.add(nozzle);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 8), glow);
      flame.rotation.x = Math.PI;
      flame.position.set(x, 0.24, z); g.add(flame);
    }

    // Полосы команды по бортам
    [-1, 1].forEach((sx) => {
      const stripe = roundSlab(0.02, 0.2, 0.05, 0.008, panelMat(accent));
      stripe.position.set(sx * 0.285, 0.44, 0.03);
      stripe.rotation.y = Math.PI / 2;
      g.add(stripe);
    });

    // Киль и антенна
    const fin = roundSlab(0.03, 0.11, 0.15, 0.01, dark);
    fin.position.set(0, 0.7, -0.17); fin.rotation.x = -0.32; g.add(fin);
    const rim = ringMesh(0.12, 0.008, steel);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.61; g.add(rim);
    const mast = tubeMesh(0.005, 0.005, 0.16, steel, 5);
    mast.position.set(0, 0.72, -0.06); g.add(mast);
    const beacon = ballMesh(0.016, panelMat(PAL.white));
    beacon.position.set(0, 0.81, -0.06); g.add(beacon);

    // Свечение под днищем
    const under = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.24, 24),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false })
    );
    under.rotation.x = -Math.PI / 2;
    under.position.y = 0.26;
    g.add(under);

    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.6, 24),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.02;
    g.add(halo);
    g.userData.halo = halo;
    g.userData.beacon = beacon;
    g.userData.flames = g.children.filter((c) => c.material === glow && c.geometry.type === 'ConeGeometry');

    if (withDrones) {
      const drones = [];
      for (let i = 0; i < 2; i++) {
        const d = new THREE.Group();
        const ring = ringMesh(0.045, 0.012, steel);
        ring.rotation.x = Math.PI / 2; d.add(ring);
        const eye = ballMesh(0.018, panelMat(accent));
        eye.scale.set(1, 0.6, 1); d.add(eye);
        const l1 = ballMesh(0.006, panelMat(PAL.white));
        l1.position.set(0.05, 0, 0); d.add(l1);
        d.userData.spinZ = [ring];
        d.userData.eye = eye;
        g.add(d);
        drones.push(d);
      }
      g.userData.drones = drones;
    }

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
    g.userData.lights = { dome, beacon, light };
    return g;
  }

  function buildUnits(state) {
    rewardHash = '';
    // чистим
    while (unitGroup.children.length) unitGroup.remove(unitGroup.children[0]);
    while (colonyGroup.children.length) colonyGroup.remove(colonyGroup.children[0]);
    aiShips = {};
    aiColonies = {};

    playerShip = makeShip(0xcfdcea, TEAM.player.accent, true);
    playerShip.add(teamRing(TEAM.player.ring));
    const st = SF.state.tileAt(state, state.ship.col, state.ship.row);
    placeOnTile(playerShip, st, tileTopY(st));
    unitGroup.add(playerShip);

    state.factions.forEach((f) => {
      const ship = makeShip(f.color, 0xffd7c4);
      ship.add(teamRing(TEAM.rival.ring));
      const t = SF.state.tileAt(state, f.ship.col, f.ship.row);
      placeOnTile(ship, t, tileTopY(t));
      ship.visible = false;
      unitGroup.add(ship);
      aiShips[f.id] = ship;
    });

    if (state.colony) {
      playerColony = makeColony(0xbfe4ff, 0x7fffa0);
      const t = SF.state.tileAt(state, state.colony.col, state.colony.row);
      if (t) {
        placeOnTile(playerColony, t, tileTopY(t));
        tagTile(playerColony, state.colony);
      }
      colonyGroup.add(playerColony);
    }
  }

  /* ---------- модели юнитов ---------- */

  const TEAM = {
    player: { body: 0x35618f, accent: 0x7fd8e8, ring: 0x3fb6e8 },
    rival:  { body: 0x8f3a2c, accent: 0xff9f7a, ring: 0xff5a3d }
  };

  const PAL = {
    dark: 0x2b3038, mid: 0x39414c, light: 0x8d97a5, steel: 0x6a7482,
    amber: 0xf5c15a, red: 0xff6b6b, teal: 0x7fd8e8, green: 0x6fbf5a,
    orange: 0xd08a3c, white: 0xe8eef5, brown: 0x7a5a3a
  };

  let contactTex = null;

  /** Мягкое тёмное пятно под объектом: читаемость на любом рельефе. */
  function contactShadowTexture() {
    if (contactTex) return contactTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 1, 32, 32, 31);
    rg.addColorStop(0, 'rgba(0,0,0,0.62)');
    rg.addColorStop(0.45, 'rgba(0,0,0,0.34)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(32, 32, 31, 0, Math.PI * 2);
    g.fill();
    contactTex = new THREE.CanvasTexture(c);
    return contactTex;
  }

  function contactShadow(r) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(r * 2, r * 2),
      new THREE.MeshBasicMaterial({
        map: contactShadowTexture(), transparent: true, opacity: 0.95,
        depthWrite: false, side: THREE.DoubleSide
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.015;
    m.renderOrder = 3;
    m.userData.isHelper = true;
    return m;
  }

  /** Матовый материал «как на концепте»: почти без блеска, гранёный. */
  function unitMat(color, opts) {
    return new THREE.MeshStandardMaterial(Object.assign({
      color, roughness: 0.85, metalness: 0.12, flatShading: true, envMapIntensity: 0.3
    }, opts || {}));
  }

  /** Светящаяся панель (окно, визор, лампа). */
  function panelMat(color) {
    return new THREE.MeshBasicMaterial({ color });
  }

  /** Скруглённая плита: прямоугольник со скруглениями, выдавленный вверх. */
  function roundSlab(w, d, h, r, material) {
    const rr = Math.min(r, Math.min(w, d) / 2 - 0.002);
    const x = -w / 2, y = -d / 2;
    const s = new THREE.Shape();
    s.moveTo(x + rr, y);
    s.lineTo(x + w - rr, y); s.quadraticCurveTo(x + w, y, x + w, y + rr);
    s.lineTo(x + w, y + d - rr); s.quadraticCurveTo(x + w, y + d, x + w - rr, y + d);
    s.lineTo(x + rr, y + d); s.quadraticCurveTo(x, y + d, x, y + d - rr);
    s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
    const bevel = Math.min(rr * 0.5, h * 0.3);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: Math.max(0.002, h - bevel * 2), bevelEnabled: true,
      bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, bevel, 0);
    const m = new THREE.Mesh(geo, material);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function ballMesh(r, material, sx, sy, sz) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 9), material);
    if (sx !== undefined) m.scale.set(sx, sy, sz);
    m.castShadow = true;
    return m;
  }

  function tubeMesh(rTop, rBot, h, material, seg) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg || 12), material);
    m.castShadow = true;
    return m;
  }

  function ringMesh(r, t, material) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 20), material);
    m.castShadow = true;
    return m;
  }

  /** Кольцо команды под юнитом: сразу видно, чей это отряд. */
  function teamRing(color) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.27, 0.33, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.012;
    return m;
  }

  /** Мягкое цветное пятно под юнитом: на любом рельефе видно, где чей отряд. */
  function teamSpot(color) {
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 28),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.3, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.008;
    return m;
  }

  function wheelSet(g, radius, width, xs, zs, material) {
    const wheels = [];
    xs.forEach((x) => zs.forEach((z) => {
      const w = tubeMesh(radius, radius, width, material, 14);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, radius, z);
      g.add(w);
      wheels.push(w);
    }));
    g.userData.wheels = wheels;
  }

  /** Мелкие «гриблсы» сверху корпуса — та самая низкополигональная детализация. */
  function greebles(g, list, material) {
    list.forEach((b) => {
      const m = roundSlab(b[2], b[3], b[4], 0.006, material);
      m.position.set(b[0], b[1], b[5] || 0);
      g.add(m);
    });
  }

  /** Рабочий: серо-синий погрузчик с янтарным окном, на ногах. */
  function makeWorkerMesh(color, accent, type) {
    const g = new THREE.Group();
    const hull = unitMat(color, { roughness: 0.8 });
    const light = unitMat(PAL.light, { roughness: 0.75, metalness: 0.2 });
    const dark = unitMat(PAL.dark);

    [-1, 1].forEach((sx) => {
      const leg = tubeMesh(0.028, 0.034, 0.15, dark, 8);
      leg.position.set(sx * 0.062, 0.075, 0); g.add(leg);
      const foot = roundSlab(0.075, 0.11, 0.04, 0.012, dark);
      foot.position.set(sx * 0.062, 0, 0.015); g.add(foot);
    });

    const body = roundSlab(0.24, 0.2, 0.2, 0.015, light);
    body.position.y = 0.15; g.add(body);
    const back = roundSlab(0.24, 0.05, 0.2, 0.012, hull);
    back.position.set(0, 0.15, -0.085); g.add(back);

    const win = roundSlab(0.145, 0.02, 0.1, 0.008, panelMat(PAL.amber));
    win.position.set(0, 0.245, 0.098); g.add(win);

    const head = roundSlab(0.17, 0.14, 0.09, 0.014, light);
    head.position.y = 0.35; g.add(head);
    const visor = roundSlab(0.1, 0.02, 0.04, 0.006, panelMat(PAL.white));
    visor.position.set(0, 0.375, 0.068); g.add(visor);

    [-1, 1].forEach((sx) => {
      const pad = roundSlab(0.05, 0.12, 0.05, 0.01, hull);
      pad.position.set(sx * 0.13, 0.2, 0.01); g.add(pad);
    });

    const sensor = ringMesh(0.045, 0.012, unitMat(PAL.steel));
    sensor.rotation.y = Math.PI / 2;
    sensor.position.set(0.13, 0.16, 0.05); g.add(sensor);
    g.userData.spinY = [sensor];
    const dot = ballMesh(0.016, panelMat(accent));
    dot.position.set(0.13, 0.16, 0.05); g.add(dot);

    if (type === 'engineer') {
      const hat = ballMesh(0.075, unitMat(PAL.brown, { roughness: 0.95 }), 1.1, 0.55, 1.1);
      hat.position.y = 0.41; g.add(hat);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.11, 8), unitMat(PAL.orange));
      cone.position.set(0.11, 0.11, 0.11); cone.castShadow = true; g.add(cone);
    }
    return g;
  }

  /** Колонист: гусеничная платформа, стеклянный купол, ящик. */
  function makeSettlerMesh(color, accent) {
    const g = new THREE.Group();
    const hull = unitMat(color, { roughness: 0.8 });
    const dark = unitMat(PAL.dark);

    const base = roundSlab(0.34, 0.4, 0.11, 0.02, dark);
    base.position.y = 0.035; g.add(base);
    [-1, 1].forEach((sx) => {
      const track = roundSlab(0.07, 0.42, 0.1, 0.02, unitMat(PAL.mid));
      track.position.set(sx * 0.175, 0.005, 0); g.add(track);
    });
    const deck = roundSlab(0.26, 0.3, 0.05, 0.015, hull);
    deck.position.y = 0.145; g.add(deck);

    const domeMat = unitMat(PAL.teal, { roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.55, flatShading: true });
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      domeMat
    );
    g.userData.pulse = { mat: domeMat, base: 0.45, amp: 0.18 };
    dome.position.y = 0.19; g.add(dome);
    const core = ballMesh(0.035, panelMat(0xbfefff));
    core.position.set(0, 0.24, 0); g.add(core);

    const crate = roundSlab(0.1, 0.1, 0.1, 0.01, unitMat(PAL.brown, { roughness: 0.95 }));
    crate.position.set(0.13, 0.19, -0.06); g.add(crate);

    const strip = roundSlab(0.13, 0.02, 0.035, 0.006, panelMat(PAL.green));
    strip.position.set(-0.02, 0.16, 0.152); g.add(strip);
    return g;
  }

  /** Штурмовик: двуногий мех с розовым визором и белым щитом. */
  function makeTrooperMesh(color, accent) {
    const g = new THREE.Group();
    const hull = unitMat(color, { roughness: 0.8 });
    const dark = unitMat(PAL.dark);
    const light = unitMat(PAL.light, { roughness: 0.7, metalness: 0.25 });

    [-1, 1].forEach((sx) => {
      const leg = roundSlab(0.09, 0.11, 0.19, 0.014, dark);
      leg.position.set(sx * 0.075, 0.02, 0); g.add(leg);
      const knee = roundSlab(0.1, 0.08, 0.05, 0.012, hull);
      knee.position.set(sx * 0.075, 0.11, 0.01); g.add(knee);
    });
    const hips = roundSlab(0.2, 0.13, 0.06, 0.015, dark);
    hips.position.y = 0.2; g.add(hips);

    const torso = roundSlab(0.24, 0.17, 0.2, 0.02, hull);
    torso.position.y = 0.24; g.add(torso);
    const chest = roundSlab(0.11, 0.02, 0.09, 0.008, panelMat(PAL.red));
    chest.position.set(0.02, 0.32, 0.09); g.add(chest);

    const head = roundSlab(0.15, 0.12, 0.08, 0.012, dark);
    head.position.set(0, 0.45, -0.01); g.add(head);
    const eye = roundSlab(0.09, 0.02, 0.03, 0.005, panelMat(PAL.red));
    eye.position.set(0, 0.465, 0.06); g.add(eye);
    g.userData.flicker = { mesh: eye, dim: 0.45 };

    const shield = roundSlab(0.05, 0.13, 0.16, 0.012, light);
    shield.position.set(-0.16, 0.31, 0.01); g.add(shield);
    const gun = tubeMesh(0.018, 0.022, 0.16, dark, 8);
    gun.rotation.x = Math.PI / 2;
    gun.position.set(0.16, 0.3, 0.09); g.add(gun);
    return g;
  }

  /** Тяжёлый мех: массивный корпус, янтарный визор, руки. */
  function makeMechMesh(color, accent, type) {
    const g = new THREE.Group();
    const hull = unitMat(color, { roughness: 0.8 });
    const dark = unitMat(PAL.dark);
    const steel = unitMat(PAL.steel, { roughness: 0.7, metalness: 0.3 });

    [-1, 1].forEach((sx) => {
      const leg = roundSlab(0.11, 0.13, 0.2, 0.015, dark);
      leg.position.set(sx * 0.09, 0.02, 0); g.add(leg);
    });
    const torso = roundSlab(0.3, 0.22, 0.26, 0.02, hull);
    torso.position.y = 0.21; g.add(torso);

    const visor = roundSlab(0.16, 0.02, 0.11, 0.01, panelMat(PAL.amber));
    visor.position.set(-0.02, 0.32, 0.11); g.add(visor);
    g.userData.flicker = { mesh: visor, dim: 0.6 };
    const brow = roundSlab(0.3, 0.06, 0.05, 0.012, dark);
    brow.position.set(0, 0.38, 0.02); g.add(brow);

    [-1, 1].forEach((sx) => {
      const shoulder = roundSlab(0.09, 0.14, 0.1, 0.015, steel);
      shoulder.position.set(sx * 0.19, 0.34, 0); g.add(shoulder);
      const arm = roundSlab(0.07, 0.09, 0.16, 0.012, dark);
      arm.position.set(sx * 0.19, 0.17, 0.03); g.add(arm);
    });
    const pod = roundSlab(0.08, 0.12, 0.09, 0.012, dark);
    pod.position.set(-0.14, 0.3, -0.11); g.add(pod);

    if (type === 'raider') {
      [-1, 1].forEach((sx) => {
        const blade = roundSlab(0.14, 0.03, 0.03, 0.008, steel);
        blade.position.set(sx * 0.2, 0.42, 0.02);
        blade.rotation.z = sx * 0.5;
        g.add(blade);
      });
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.11, 6), steel);
      spike.position.set(0, 0.5, -0.05); spike.castShadow = true; g.add(spike);
      const ember = ballMesh(0.022, panelMat(PAL.red));
      ember.position.set(0.1, 0.34, 0.11); g.add(ember);
    }
    return g;
  }

  /** Экскаватор: оранжевая кабина, стрела с белым ковшом, гусеницы. */
  function makeExcavatorMesh(color, accent) {
    const g = new THREE.Group();
    const dark = unitMat(PAL.dark);
    const orange = unitMat(PAL.orange, { roughness: 0.8 });

    const base = roundSlab(0.32, 0.36, 0.1, 0.02, dark);
    base.position.y = 0.03; g.add(base);
    [-1, 1].forEach((sx) => {
      const track = roundSlab(0.07, 0.38, 0.1, 0.02, unitMat(PAL.mid));
      track.position.set(sx * 0.165, 0.0, 0); g.add(track);
    });

    const cabin = roundSlab(0.2, 0.2, 0.17, 0.02, orange);
    cabin.position.set(-0.03, 0.13, -0.02); g.add(cabin);
    const win = roundSlab(0.11, 0.02, 0.09, 0.008, panelMat(PAL.amber));
    win.position.set(-0.03, 0.22, 0.08); g.add(win);

    const boom = roundSlab(0.06, 0.22, 0.06, 0.01, orange);
    boom.position.set(0.08, 0.24, 0.06);
    boom.rotation.x = 0.55; g.add(boom);
    g.userData.sway = { obj: boom, base: 0.55, amp: 0.09 };
    const stick = roundSlab(0.05, 0.18, 0.05, 0.01, orange);
    stick.position.set(0.08, 0.17, 0.2);
    stick.rotation.x = -0.85; g.add(stick);

    const bucket = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.1, 8), unitMat(PAL.white, { roughness: 0.6 }));
    bucket.rotation.x = Math.PI;
    bucket.position.set(0.08, 0.07, 0.27);
    bucket.castShadow = true; g.add(bucket);

    const lamp = ballMesh(0.018, panelMat(PAL.amber));
    lamp.position.set(-0.1, 0.3, 0.02); g.add(lamp);
    return g;
  }

  /** Титан: тяжёлая башня с зубцами и шипами. */
  function makeTitanMesh(color, accent) {
    const g = new THREE.Group();
    const dark = unitMat(PAL.dark, { roughness: 0.9 });
    const mid = unitMat(PAL.mid, { roughness: 0.85 });

    [-1, 1].forEach((sx) => {
      const leg = roundSlab(0.13, 0.16, 0.24, 0.02, dark);
      leg.position.set(sx * 0.11, 0.02, 0); g.add(leg);
    });

    const tower = roundSlab(0.36, 0.3, 0.42, 0.02, dark);
    tower.position.y = 0.22; g.add(tower);
    const belt = roundSlab(0.38, 0.32, 0.06, 0.015, mid);
    belt.position.y = 0.34; g.add(belt);
    const crown = roundSlab(0.34, 0.28, 0.12, 0.015, dark);
    crown.position.y = 0.62; g.add(crown);

    // зубцы по периметру
    [[-0.14, 0.12], [0.14, 0.12], [-0.14, -0.12], [0.14, -0.12]].forEach((p) => {
      const tooth = roundSlab(0.07, 0.07, 0.08, 0.008, dark);
      tooth.position.set(p[0], 0.74, p[1]); g.add(tooth);
    });
    // шипы
    [[-0.15, 0.1], [0.15, 0.1], [-0.15, -0.1], [0.15, -0.1]].forEach((p) => {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 6), mid);
      spike.position.set(p[0], 0.86, p[1]);
      spike.castShadow = true; g.add(spike);
    });

    const light = roundSlab(0.08, 0.02, 0.07, 0.006, panelMat(PAL.white));
    light.position.set(0, 0.52, 0.152); g.add(light);
    g.userData.flicker = { mesh: light, dim: 0.25 };
    const core = roundSlab(0.12, 0.02, 0.04, 0.006, panelMat(accent));
    core.position.set(0, 0.28, 0.152); g.add(core);
    const glow = ballMesh(0.028, panelMat(accent));
    glow.position.set(0, 0.62, 0.15); g.add(glow);
    g.userData.spinY = [glow];
    return g;
  }

  /** Разведчик: лёгкий корпус на тонких лапах, антенна. */
  function makeScoutMesh(color, accent) {
    const g = new THREE.Group();
    const hull = unitMat(color, { roughness: 0.8 });
    const dark = unitMat(PAL.dark);
    const light = unitMat(PAL.light, { roughness: 0.7, metalness: 0.25 });

    const body = roundSlab(0.14, 0.16, 0.1, 0.015, hull);
    body.position.y = 0.2; g.add(body);
    const head = ballMesh(0.065, light, 1, 0.85, 1);
    head.position.y = 0.3; g.add(head);
    const eye = roundSlab(0.05, 0.02, 0.022, 0.004, panelMat(PAL.white));
    eye.position.set(0, 0.31, 0.055); g.add(eye);

    [0, 1, 2, 3].forEach((i) => {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = tubeMesh(0.012, 0.016, 0.2, dark, 6);
      leg.position.set(Math.cos(a) * 0.09, 0.1, Math.sin(a) * 0.09);
      leg.rotation.z = Math.cos(a) * 0.45;
      leg.rotation.x = -Math.sin(a) * 0.45;
      g.add(leg);
      const foot = roundSlab(0.05, 0.05, 0.02, 0.006, dark);
      foot.position.set(Math.cos(a) * 0.15, 0.01, Math.sin(a) * 0.15);
      g.add(foot);
    });

    const mast = tubeMesh(0.005, 0.005, 0.22, unitMat(PAL.steel), 5);
    mast.position.set(0.03, 0.44, -0.03); g.add(mast);
    const tip = ballMesh(0.014, panelMat(PAL.white));
    tip.position.set(0.03, 0.56, -0.03); g.add(tip);
    g.userData.flicker = { mesh: tip, dim: 0.15 };
    const lamp = ballMesh(0.016, panelMat(accent));
    lamp.position.set(-0.05, 0.24, 0.03); g.add(lamp);
    return g;
  }

  /** Медик: светлый фургон с голограммой и крестом. */
  function makeMedicMesh(color, accent) {
    const g = new THREE.Group();
    const shell = unitMat(PAL.white, { roughness: 0.7, metalness: 0.15 });
    const dark = unitMat(PAL.dark);

    const body = roundSlab(0.28, 0.34, 0.2, 0.02, shell);
    body.position.y = 0.08; g.add(body);
    const roof = roundSlab(0.24, 0.28, 0.03, 0.015, unitMat(PAL.light, { roughness: 0.6 }));
    roof.position.y = 0.28; g.add(roof);

    const holoMat = unitMat(PAL.teal, { roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.5, flatShading: true });
    const holo = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      holoMat
    );
    g.userData.pulse = { mat: holoMat, base: 0.32, amp: 0.28 };
    holo.position.set(0, 0.29, 0.02); g.add(holo);
    const core = ballMesh(0.025, panelMat(0x9fe6ff));
    core.position.set(0, 0.33, 0.02); g.add(core);

    const c1 = roundSlab(0.11, 0.035, 0.02, 0.005, panelMat(PAL.red));
    c1.position.set(0, 0.11, 0.172); g.add(c1);
    const c2 = roundSlab(0.035, 0.11, 0.02, 0.005, panelMat(PAL.red));
    c2.position.set(0, 0.11, 0.172); g.add(c2);

    const base = ringMesh(0.15, 0.012, panelMat(accent));
    base.rotation.x = Math.PI / 2;
    base.position.y = 0.02; g.add(base);
    g.userData.spinZ = [base];
    wheelSet(g, 0.055, 0.04, [-0.14, 0.14], [-0.1, 0.1], dark);
    return g;
  }

  /** Дрон: кольцо с линзой, без корпуса. */
  function makeDroneMesh(color, accent) {
    const g = new THREE.Group();
    const steel = unitMat(PAL.steel, { roughness: 0.6, metalness: 0.35 });
    const dark = unitMat(PAL.dark);

    const ring = ringMesh(0.17, 0.045, steel);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.42; g.add(ring);
    g.userData.spinZ = [ring];
    const disc = tubeMesh(0.14, 0.14, 0.02, dark, 20);
    disc.position.y = 0.42; g.add(disc);
    const lens = ballMesh(0.045, panelMat(accent));
    lens.scale.set(1, 0.5, 1);
    lens.position.y = 0.44; g.add(lens);
    g.userData.flicker = { mesh: lens, dim: 0.55 };
    const rim = ringMesh(0.1, 0.008, panelMat(PAL.teal));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.435; g.add(rim);
    g.userData.spinZ = [ring, rim];

    [-1, 1].forEach((sx) => {
      const fin = roundSlab(0.05, 0.1, 0.02, 0.006, steel);
      fin.position.set(sx * 0.2, 0.42, 0);
      fin.rotation.z = sx * 0.3; g.add(fin);
    });
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
    beam.position.y = 0.3; beam.rotation.x = Math.PI; g.add(beam);
    return g;
  }

  /** Савант: монолит-цилиндр на кольце, антенна. */
  function makeSavantMesh(color, accent) {
    const g = new THREE.Group();
    const steel = unitMat(PAL.steel, { roughness: 0.65, metalness: 0.3 });
    const dark = unitMat(PAL.dark);

    const base = ringMesh(0.15, 0.035, steel);
    base.rotation.x = Math.PI / 2;
    base.position.y = 0.04; g.add(base);
    const plinth = tubeMesh(0.13, 0.14, 0.05, dark, 14);
    plinth.position.y = 0.055; g.add(plinth);

    const column = tubeMesh(0.095, 0.1, 0.36, unitMat(PAL.teal, { roughness: 0.3, metalness: 0.25 }), 14);
    column.position.y = 0.26; g.add(column);
    const cap = tubeMesh(0.1, 0.1, 0.03, steel, 14);
    cap.position.y = 0.45; g.add(cap);

    const band = ringMesh(0.1, 0.008, panelMat(accent));
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.3; g.add(band);
    g.userData.spinZ = [band];
    const core = ballMesh(0.03, panelMat(accent));
    core.position.y = 0.47; g.add(core);

    const mast = tubeMesh(0.005, 0.005, 0.16, steel, 5);
    mast.position.set(0.02, 0.55, 0); g.add(mast);
    const tip = ballMesh(0.014, panelMat(PAL.white));
    tip.position.set(0.02, 0.64, 0); g.add(tip);
    return g;
  }

  /** Садовник: зелёный корпус с листьями и белой полосой. */
  function makeGardenerMesh(color, accent) {
    const g = new THREE.Group();
    const green = unitMat(PAL.green, { roughness: 0.85 });
    const dark = unitMat(PAL.dark);

    [-1, 1].forEach((sx) => {
      const boot = roundSlab(0.07, 0.09, 0.12, 0.012, unitMat(PAL.brown, { roughness: 0.95 }));
      boot.position.set(sx * 0.06, 0.01, 0); g.add(boot);
    });
    const body = ballMesh(0.14, green, 1.05, 1.1, 1);
    body.position.y = 0.22; g.add(body);
    const visor = roundSlab(0.1, 0.02, 0.03, 0.006, panelMat(PAL.white));
    visor.position.set(0, 0.25, 0.12); g.add(visor);

    const leaves = [];
    [[-0.06, 0.36, 0.02, 0.5], [0.07, 0.37, -0.02, -0.6], [0, 0.38, 0.06, 0.1]].forEach((p) => {
      const leaf = roundSlab(0.11, 0.07, 0.012, 0.005, unitMat(0x3f7a35, { roughness: 0.9 }));
      leaf.position.set(p[0], p[1], p[2]);
      leaf.rotation.z = p[3];
      g.add(leaf);
      leaves.push({ obj: leaf, base: p[3] });
    });
    g.userData.leaves = leaves;
    const pack = roundSlab(0.08, 0.09, 0.1, 0.012, unitMat(PAL.brown, { roughness: 0.95 }));
    pack.position.set(0.1, 0.2, -0.08); g.add(pack);
    const lamp = ballMesh(0.016, panelMat(accent));
    lamp.position.set(-0.09, 0.3, 0.05); g.add(lamp);
    return g;
  }

  /** Модели юнитов по типам. color/accent — цвета команды. */
  /** Простейший маркер юнита: используется, если процедурная модель не собралась. */
  function fallbackUnitMesh(color, accent, ringColor) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.26), unitMat(color));
    body.position.y = 0.09;
    body.castShadow = true;
    g.add(body);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.14), unitMat(accent));
    cap.position.set(0, 0.2, -0.03);
    cap.castShadow = true;
    g.add(cap);
    if (ringColor !== undefined && ringColor !== null) {
      g.add(teamSpot(ringColor));
      g.add(teamRing(ringColor));
    }
    g.add(contactShadow(0.34));
    return g;
  }

  function makeUnitMesh(type, color, accent, ringColor) {
    let g;
    if (type === 'worker' || type === 'engineer') g = makeWorkerMesh(color, accent, type);
    else if (type === 'settler') g = makeSettlerMesh(color, accent);
    else if (type === 'trooper') g = makeTrooperMesh(color, accent);
    else if (type === 'mech' || type === 'raider') g = makeMechMesh(color, accent, type);
    else if (type === 'excavator') g = makeExcavatorMesh(color, accent);
    else if (type === 'titan') g = makeTitanMesh(color, accent);
    else if (type === 'drone') g = makeDroneMesh(color, accent);
    else if (type === 'medic') g = makeMedicMesh(color, accent);
    else if (type === 'scout') g = makeScoutMesh(color, accent);
    else if (type === 'savant') g = makeSavantMesh(color, accent);
    else if (type === 'gardener') g = makeGardenerMesh(color, accent);
    else g = makeSettlerMesh(color, accent);
    if (ringColor !== undefined && ringColor !== null) {
      g.add(teamSpot(ringColor));
      g.add(teamRing(ringColor));
    }
    g.add(contactShadow(0.34));
    return g;
  }

  /* ---------- маркеры аномалий ---------- */

  let rewardGroup = null;
  let rewardHash = '';

  function syncRewards(state) {
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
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
      placeOnTile(g, t, y);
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
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
    if (playerShip) {
      const t = SF.state.tileAt(state, state.ship.col, state.ship.row);
      if (t) tweenToTile(playerShip, t, tileTopY(t), 0.5);
    }
    state.factions.forEach((f) => {
      const ship = aiShips[f.id];
      if (ship) {
        const t = SF.state.tileAt(state, f.ship.col, f.ship.row);
        if (t) tweenToTile(ship, t, tileTopY(t), 0.45);
        const dead = f.defeated || f.ship.dead;
        ship.visible = !dead && visibleAt(state, SF.state.idx(f.ship.col, f.ship.row));
      }
      if (f.colony) {
        const g = ensureAIColony(f);
        const t = SF.state.tileAt(state, f.colony.col, f.colony.row);
        if (t) {
          placeOnTile(g, t, tileTopY(t));
          tagTile(g, f.colony);
        }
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
      const t = SF.state.tileAt(state, state.colony.col, state.colony.row);
      if (t) {
        placeOnTile(playerColony, t, tileTopY(t));
        tagTile(playerColony, state.colony);
      }
    }

    syncPlayerUnits(state);
    syncImprovements(state);
    syncOutposts(state);
    syncTurrets(state);
    syncRewards(state);
  }

  /** Юниты игрока: рабочие и колонисты. */
  function syncPlayerUnits(state) {
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
    if (unitGroup && scene && unitGroup.parent !== scene) scene.add(unitGroup);
    const alive = new Set();
    const order = (state.units || [])
      .filter((u) => u.alive !== false && (!u.owner || u.owner === 'player') && u.moves > 0)
      .sort((a, b) => (a.id || 0) - (b.id || 0))
      .map((u) => String(u.id));
    (state.units || []).forEach((u) => {
      if (u.alive === false) return;
      const t = SF.state.tileAt(state, u.col, u.row);
      if (!t) return;   // битый юнит не должен ронять синк остальных
      alive.add(String(u.id));
      let mesh = unitMeshes[u.id];
      if (!mesh) {
        const team = (!u.owner || u.owner === 'player') ? TEAM.player : TEAM.rival;
        try {
          mesh = makeUnitMesh(u.type, team.body, team.accent, team.ring);
          if (!mesh || !mesh.children.length) throw new Error('пустая модель');
        } catch (err) {
          // Одна кривая модель не должна скрывать всех юнитов: ставим заметную заглушку.
          mesh = fallbackUnitMesh(team.body, team.accent, team.ring);
          console.warn('юнит ' + u.type + ': модель не собралась', err);
        }
        mesh.scale.setScalar(CONFIG.UNIT_SCALE || 2.9);
        tagTile(mesh, { col: u.col, row: u.row });
        unitGroup.add(mesh);
        unitMeshes[u.id] = mesh;
        placeOnTile(mesh, t, tileTopY(t));
      }
      const topY = tileTopY(t);
      if (mesh.userData.lastCol !== undefined && (mesh.userData.lastCol !== u.col || mesh.userData.lastRow !== u.row)) {
        const team = (!u.owner || u.owner === 'player') ? TEAM.player : TEAM.rival;
        burstAt(mesh.userData.lastCol, mesh.userData.lastRow, team.ring, 6);
      }
      mesh.userData.lastCol = u.col;
      mesh.userData.lastRow = u.row;
      tagTile(mesh, { col: u.col, row: u.row });
      mesh.userData.baseY = topY;
      // Точка на поверхности и нормаль: покачивание должно идти вдоль нормали,
      // иначе на высоких широтах юнит «проваливается» внутрь глобуса.
      const bp = tilePoint(t.col, topY);
      mesh.userData.basePos = (mesh.userData.basePos || new THREE.Vector3()).copy(bp);
      mesh.userData.baseDir = (mesh.userData.baseDir || new THREE.Vector3()).copy(bp).normalize();
      tweenToTile(mesh, t, topY, 0.45);
      mesh.visible = true;   // свои юниты не скрываются туманом
      mesh.userData.idle = Math.random() * 6;

      // Бейдж с номером очереди над юнитом, у которого остались ходы.
      const mine = !u.owner || u.owner === 'player';
      if (!mesh.userData.readyDot) {
        // Высоту маркера меряем по bbox модели, иначе он тонет в голове юнита.
        const bb = new THREE.Box3().setFromObject(mesh);
        const topLocal = mesh.scale.y ? (bb.max.y - mesh.position.y) / mesh.scale.y : 0.7;
        const dy = Math.max(0.35, topLocal) + 0.16;
        const badge = new THREE.Sprite(new THREE.SpriteMaterial({
          map: orderTexture(1), transparent: true, depthTest: false, depthWrite: false
        }));
        badge.scale.set(0.23, 0.23, 0.23);
        badge.position.y = dy;
        badge.renderOrder = 12;
        badge.userData.isHelper = true;
        mesh.add(badge);
        mesh.userData.readyDot = badge;
        mesh.userData.readyY = dy;
      }
      // Красное кольцо под рейдером, который подошёл к нашим владениям.
      if (!mine) {
        if (!mesh.userData.threatRing) {
          const ring = makeHexRing(0.34, 0.44, 0xff4a3d);
          ring.position.y = 0.01;
          ring.renderOrder = 9;
          mesh.add(ring);
          mesh.userData.threatRing = ring;
        }
        mesh.userData.threatRing.visible = !!u.threat;
      }

      const badge = mesh.userData.readyDot;
      const ready = mine && u.moves > 0;
      badge.userData.want = ready;
      badge.visible = ready;
      if (ready) {
        const n = order.indexOf(String(u.id)) + 1;
        if (n > 0 && badge.userData.n !== n) {
          badge.material.map = orderTexture(n);
          badge.material.needsUpdate = true;
          badge.userData.n = n;
        }
      }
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
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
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
      placeOnTile(g, tile, tileTopY(tile));
      tagTile(g, t);
      turretGroup.add(g);
    });
  }

  /** Постройки на гексах (фермы, шахты, генераторы). */
  let improveHash = '';

  /** Модель улучшения гекса (ферма/шахта/генератор) с учётом уровня. */
  function makeImprovementMesh(key, lvl) {
    const g = new THREE.Group();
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

    return g;
  }

  function syncImprovements(state) {
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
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
      const y = tileTopY(t);
      const key = t.improve.key;
      const lvl = t.improve.lvl || 1;
      const g = makeImprovementMesh(key, lvl);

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

      placeOnTile(g, t, y);
      tagTile(g, t);
      g.visible = state.fog[SF.state.idx(t.col, t.row)] >= 1 || visibleAt(state, SF.state.idx(t.col, t.row));
      improveGroup.add(g);
    });
  }

  /** Аванпосты игрока. */
  let outpostHash = '';

  function syncOutposts(state) {
    shadowDirty();   // геометрия меняется — тень пересобираем один раз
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
      const t = SF.state.tileAt(state, o.col, o.row);
      placeOnTile(g, t, tileTopY(t));
      tagTile(g, o);
      g.visible = state.fog[SF.state.idx(o.col, o.row)] >= 1 || visibleAt(state, SF.state.idx(o.col, o.row));
      outpostGroup.add(g);
    });
  }

  function tweenTo(obj, x, y, z, dur, q) {
    if (Math.abs(obj.position.x - x) < 0.001 && Math.abs(obj.position.y - y) < 0.001
      && Math.abs(obj.position.z - z) < 0.001) return;
    for (let i = tweens.length - 1; i >= 0; i--) {
      if (tweens[i].obj === obj) tweens.splice(i, 1);
    }
    tweens.push({ obj, fx: obj.position.x, fy: obj.position.y, fz: obj.position.z, tx: x, ty: y, tz: z, t: 0, dur, q: q || null });
  }

  /** Плавно переставить объект на гекс с разворотом по нормали планеты. */
  function tweenToTile(obj, tile, h, dur) {
    const c = H.globeCenter(tile.col);
    const p = tilePoint(tile.col, h);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, _tmpV.set(c[0], c[1], c[2]));
    tweenTo(obj, p.x, p.y, p.z, dur, q);
  }

  /* ================= частицы ================= */

  function burstAt(col, row, color, count) {
    const t = SF.game.state ? SF.state.tileAt(SF.game.state, col, row) : null;
    const h = t ? tileTopY(t) : 0.3;
    const c = H.globeCenter(col);
    const up = new THREE.Vector3(c[0], c[1], c[2]);
    const ref = Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const tu = new THREE.Vector3().crossVectors(up, ref).normalize();
    const tw = new THREE.Vector3().crossVectors(tu, up).normalize();
    const base = up.clone().multiplyScalar(H.GLOBE.R + h + 0.2);
    for (let i = 0; i < (count || 24); i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.07, 0.07),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
      );
      const ox = (Math.random() - 0.5) * 0.8;
      const oz = (Math.random() - 0.5) * 0.8;
      m.position.set(
        base.x + tu.x * ox + tw.x * oz + up.x * Math.random() * 0.3,
        base.y + tu.y * ox + tw.y * oz + up.y * Math.random() * 0.3,
        base.z + tu.z * ox + tw.z * oz + up.z * Math.random() * 0.3
      );
      m.userData.v = new THREE.Vector3()
        .addScaledVector(up, 1.8 + Math.random() * 2)
        .addScaledVector(tu, (Math.random() - 0.5) * 2)
        .addScaledVector(tw, (Math.random() - 0.5) * 2);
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
    if (atmoGlow) atmoGlow.visible = false;
    if (atmoHalo) atmoHalo.visible = false;
    applyTheme(null);
    if (SF.camera.setMode) SF.camera.setMode('space');
    SF.camera.focusOn(0, 0, 0, true);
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
    if (dust) dust.visible = particlesOn;
    if (dustFar) dustFar.visible = particlesOn;
    if (atmoGlow) atmoGlow.visible = true;
    if (atmoHalo) atmoHalo.visible = true;
    if (SF.camera.setMode) SF.camera.setMode('globe');
    const p = tilePoint(state.ship.col, tileTopY(SF.state.tileAt(state, state.ship.col, state.ship.row)) || 0);
    SF.camera.focusOn(p.x, p.y, p.z, true);
    SF.camera.setView(CONFIG.CAM_PITCH_START, SF.camera.globeDist ? SF.camera.globeDist() : CONFIG.CAM_DIST);
  }

  /** IBL: карта окружения из градиента, чтобы металл и лёд перестали быть пластиком. */
  function buildEnvironment() {
    if (!THREE.PMREMGenerator || !renderer || envMap) return;
    try {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 64;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 0, 64);
      grd.addColorStop(0, '#0a1630');
      grd.addColorStop(0.45, '#4f7fb8');
      grd.addColorStop(0.55, '#b9d8f5');
      grd.addColorStop(1, '#1b2436');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 64);
      const sun = g.createRadialGradient(96, 18, 2, 96, 18, 22);
      sun.addColorStop(0, '#fff6dd');
      sun.addColorStop(1, 'rgba(255,246,221,0)');
      g.fillStyle = sun;
      g.fillRect(70, 0, 60, 44);
      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      envMap = pmrem.fromEquirectangular(tex).texture;
      scene.environment = envMap;
      tex.dispose();
      pmrem.dispose();
    } catch (e) { envMap = null; }
  }

  /** Отражения из IBL на r128 включаются только через envMapIntensity,
   *  а по умолчанию 1.0 — сцена выгорает. Держим их деликатными. */
  function applyEnvIntensity(v) {
    const seen = new Set();
    const touch = (m) => {
      if (!m || seen.has(m)) return;
      seen.add(m);
      if (m.envMapIntensity !== undefined) m.envMapIntensity = v;
    };
    if (scene) {
      scene.traverse((o) => {
        if (!o.material) return;
        if (Array.isArray(o.material)) o.material.forEach(touch);
        else touch(o.material);
      });
    }
    Object.keys(matCache).forEach((k) => touch(matCache[k]));
  }

  /** Погода планеты: пыль, снег или споры — висит вокруг глобуса и дрейфует. */
  /** Погода планеты: снег, пыль или споры. Всё движение — в вершинном
   *  шейдере: процессор каждый кадр отдаёт только uTime, а не пересчитывает
   *  300+ позиций, как было с PointsMaterial. */
  function buildWeather(state) {
    if (weather) {
      scene.remove(weather);
      weather.geometry.dispose();
      weather.material.dispose();
      weather = null;
    }
    if (!state || !state.planet) return;
    const p = state.planet;

    let color = 0xd9c79a, count = 340, size = 0.06, drift = 0.05, spin = 0.012, opacity = 0.6;
    if (p.temp < 250) { color = 0xe8f6ff; count = 460; size = 0.062; drift = 0.04; spin = 0.008; opacity = 0.72; }
    else if ((p.rad || 0) > 35 || /токсич/i.test(p.tag || '')) { color = 0xb6ff7a; count = 300; size = 0.045; drift = 0.07; spin = 0.02; }
    else if ((p.water || 0) > 12) { color = 0xcfe9ff; count = 260; size = 0.04; drift = 0.06; spin = 0.014; }

    const R = H.isGlobe() ? H.GLOBE.R : 6;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const phase = new Float32Array(count);
    const scale = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(2 * Math.random() - 1);
      const r = R * (1.02 + Math.random() * 0.16);
      pos[i * 3] = Math.sin(b) * Math.cos(a) * r;
      pos[i * 3 + 1] = Math.cos(b) * r;
      pos[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
      seed[i] = Math.random();
      phase[i] = Math.random() * Math.PI * 2;
      scale[i] = 0.55 + Math.random() * 0.9;
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    g.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
    // Частицы ходят вокруг шара, поэтому обычный frustum culling их режет.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), R * 1.3);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSpin: { value: spin },
        uDrift: { value: drift },
        uSize: { value: size },
        uScale: { value: root.innerHeight * 0.5 },
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity }
      },
      vertexShader: [
        'attribute float aSeed;',
        'attribute float aPhase;',
        'attribute float aScale;',
        'uniform float uTime;',
        'uniform float uSpin;',
        'uniform float uDrift;',
        'uniform float uSize;',
        'uniform float uScale;',
        'varying float vTwinkle;',
        'void main() {',
        '  vec3 p = position;',
        '  float ang = uTime * uSpin;',
        '  float c = cos(ang);',
        '  float s = sin(ang);',
        '  p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z);',
        '  float w = uTime * (0.5 + aSeed * 0.9) + aPhase;',
        '  p += normalize(p) * sin(w) * uDrift;',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_PointSize = uSize * aScale * (uScale / max(0.8, -mv.z));',
        '  gl_Position = projectionMatrix * mv;',
        '  vTwinkle = 0.55 + 0.45 * sin(w * 1.7 + aPhase);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uColor;',
        'uniform float uOpacity;',
        'varying float vTwinkle;',
        'void main() {',
        '  float r = length(gl_PointCoord - vec2(0.5));',
        '  if (r > 0.5) discard;',
        '  float a = smoothstep(0.5, 0.05, r) * uOpacity * vTwinkle;',
        '  gl_FragColor = vec4(uColor * a, a);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    weather = new THREE.Points(g, mat);
    weather.userData.spin = spin;
    weather.userData.gpu = true;
    scene.add(weather);
  }

  function buildScene(state) {
    globeCenter = null;
    applyPlanetTheme(state);
    buildEnvironment();
    buildWeather(state);
    buildTerrain(state);
    buildGlow(state);
    buildClouds();
    buildProps(state);
    buildUnits(state);
    setFogTargets(state);
    // на старте туман ставим сразу: никакого «проявления» карты в первые секунды
    if (fogAmt && fogTarget) {
      for (let i = 0; i < fogAmt.length; i++) {
        fogAmt[i] = fogTarget[i];
        writeTileColor(state, i);
      }
      if (terrainGeo) terrainGeo.attributes.color.needsUpdate = true;
    }
    lastFogHash = state.fog.join('');
    buildProps(state);
    applyEnvIntensity(0.3);
  }

  /* ================= цикл ================= */

  /** Живой корабль: маяк мигает, дюзы дышат, дроны-эскорт летают по кругу. */
  function animateShip(ship, seed) {
    const beacon = ship.userData.beacon;
    if (beacon) {
      const on = (Math.sin(time * 2.6 + seed) > 0.55) ? 1 : 0.25;
      beacon.material.color.setRGB(on, on, on);
      beacon.scale.setScalar(0.8 + on * 0.5);
    }
    const flames = ship.userData.flames;
    if (flames) flames.forEach((f, i) => {
      const k = 0.75 + Math.sin(time * 7 + i * 1.3) * 0.25;
      f.scale.set(1, k, 1);
    });
    const drones = ship.userData.drones;
    if (drones) drones.forEach((d, i) => {
      const a = time * 0.85 + i * Math.PI + seed;
      const r = 0.62 + Math.sin(time * 0.9 + i) * 0.05;
      d.position.set(Math.cos(a) * r, 0.5 + Math.sin(time * 1.7 + i * 2) * 0.05, Math.sin(a) * r);
      d.rotation.y = -a;
      if (d.userData.spinZ) d.userData.spinZ.forEach((o) => { o.rotation.z += 0.02; });
      const eye = d.userData.eye;
      if (eye) {
        if (!d.userData.eyeBase) d.userData.eyeBase = eye.material.color.clone();
        eye.material.color.copy(d.userData.eyeBase).multiplyScalar(0.75 + Math.sin(time * 4 + i) * 0.25);
      }
    });
  }

  function tick(dt) {
    time += dt;
    // Материалы создаются и после buildScene (юниты, постройки, эффекты) —
    // раз в секунду выравниваем отражения, иначе новые объекты выжигают кадр.
    const nowMs = performance.now();
    if (nowMs - envSweep > 1000) { envSweep = nowMs; if (envMap) applyEnvIntensity(0.3); }
    const state = SF.game && SF.game.state && SF.game.state.screen === 'mission' ? SF.game.state : null;

    if (stars) stars.rotation.y += dt * 0.006;
    if (nebula && nebula.visible) nebula.rotation.y += dt * 0.004;   // зоны неба медленно уплывают
    if (galaxyGroup.visible) galaxyGroup.children.forEach((m) => { m.rotation.y += dt * m.userData.spin; });

    if (dust && dust.visible && H.isGlobe()) {
      // Каждая частица дышит по-своему: медленный дрейф + покачивание по радиусу.
      const pos = dust.geometry.attributes.position;
      const speeds = dust.geometry.userData.speed || [];
      const phases = dust.geometry.userData.phase || [];
      const R = H.GLOBE.R;
      for (let i = 0; i < pos.count; i++) {
        const sp = (speeds[i] || 0.6) * (particleSpeed || 0.3) * dt;
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const ca = Math.cos(sp * 0.5), sa = Math.sin(sp * 0.5);
        let nx = x * ca - z * sa;
        let nz = x * sa + z * ca;
        const len = Math.hypot(nx, y, nz) || 1;
        const breath = 1 + Math.sin(time * 0.6 + (phases[i] || 0)) * 0.012;
        const k = (len * breath) / len;
        pos.setXYZ(i, nx * k, y * k, nz * k);
      }
      pos.needsUpdate = true;
      if (dustFar) dustFar.rotation.y -= dt * 0.012 * (particleSpeed || 1);
    } else if (dust && dust.visible) {
      const pos = dust.geometry.attributes.position;
      const fall = particleKind === 'snow';
      const drift = particleKind === 'dust' ? 0.12 : 0;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) + (fall ? -dt * particleSpeed : dt * particleSpeed);
        if (y > 8) y = -0.5;
        if (y < -0.5) y = 8;
        pos.setY(i, y);
        if (drift) {
          let x = pos.getX(i) + Math.sin(time * 0.7 + i) * dt * drift;
          if (x > 13) x = -13; else if (x < -13) x = 13;
          pos.setX(i, x);
        }
      }
      pos.needsUpdate = true;
    }

    // Метеоры: редкие падающие звёзды в небе миссии
    if (meteors && mode === 'mission') {
      meteorTimer -= dt;
      if (meteorTimer <= 0) {
        meteorTimer = 6 + Math.random() * 10;
        const m = meteors.find((x) => !x.visible);
        if (m) {
          const R = H.isGlobe() ? H.GLOBE.R : 10;
          const a = Math.random() * Math.PI * 2;
          const b = 0.35 + Math.random() * 0.9;
          m.userData.from.set(Math.cos(a) * R * 4, b * R * 2.6, Math.sin(a) * R * 4);
          m.userData.dir.set(-Math.cos(a + 0.7) * R * 1.4, -R * 1.1, -Math.sin(a + 0.7) * R * 1.4);
          m.userData.ttl = 1.1 + Math.random() * 0.7;
          m.userData.life = m.userData.ttl;
          m.position.copy(m.userData.from);
          m.material.rotation = Math.atan2(m.userData.dir.y, Math.hypot(m.userData.dir.x, m.userData.dir.z)) + Math.PI / 2;
          m.visible = true;
        }
      }
      meteors.forEach((m) => {
        if (!m.visible) return;
        m.userData.life -= dt;
        if (m.userData.life <= 0) { m.visible = false; m.material.opacity = 0; return; }
        const k = 1 - m.userData.life / m.userData.ttl;
        m.position.copy(m.userData.from).addScaledVector(m.userData.dir, k);
        m.material.opacity = Math.sin(Math.min(1, k) * Math.PI) * 0.9;
      });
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

    // Вода: дышит и переливается
    if (waterMesh && waterGeo) {
      waterMesh.material.emissiveIntensity = 0.42 + Math.sin(time * 1.3) * 0.16;
      waterMesh.material.opacity = 0.72 + Math.sin(time * 0.8 + 1.1) * 0.04;
      // Рябь: вершины дышат по радиусу. 8 раз в секунду — глаз не ловит шаг,
      // а 4.5k вершин не грузятся в GPU каждый кадр.
      const base = waterGeo.userData.base;
      if (base && time - (waterGeo.userData.lastRipple || 0) > 0.12) {
        waterGeo.userData.lastRipple = time;
        const pos = waterGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const ph = base[i * 3] * 0.8 + base[i * 3 + 2] * 0.6;
          const k = 1 + Math.sin(time * 1.7 + ph) * 0.006;
          pos.setXYZ(i, base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k);
        }
        pos.needsUpdate = true;
      }
    }

    // Лава и кислотные разломы: медленное дыхание
    if (glowMesh) glowMesh.material.opacity = 0.08 + Math.sin(time * 1.1) * 0.035;

    // Облака плывут
    if (cloudMesh && cloudMesh.visible) cloudMesh.rotation.y += dt * 0.014;

    // Подсветка хода: дышит, чтобы её точно заметили
    for (let i = 0; i < rangePool.length; i++) {
      const q = rangePool[i];
      if (!q.visible) continue;
      const p = q.userData.pulse || 0;
      const base = p ? 0.24 : 0.13;
      q.material.opacity = base + Math.sin(time * 2.6 + i * 0.35) * (p ? 0.08 : 0.04);
    }

    // Маркеры «юнит ещё может ходить»
    if (unitGroup && unitGroup.visible) {
      unitGroup.children.forEach((m) => {
        const ring = m.userData.threatRing;
        if (ring && ring.visible) ring.material.opacity = 0.45 + Math.sin(time * 5) * 0.35;
        const dot = m.userData.readyDot;
        if (!dot || !dot.visible) return;
        const k = 0.23 + Math.sin(time * 3.2 + (m.userData.idle || 0)) * 0.012;
        dot.scale.set(k, k, k);
        dot.position.y = (m.userData.readyY || 1.02) + Math.sin(time * 2.2 + (m.userData.idle || 0)) * 0.03;
      });
    }

    // Выделение
    if (hoverRing && hoverRing.visible) {
      hoverRing.material.opacity = 0.24 + Math.sin(time * 6) * 0.08;
    }
    if (weather && weather.material.uniforms) {
      // Один юниформ на кадр вместо пересчёта сотен позиций на процессоре.
      weather.material.uniforms.uTime.value = time;
      weather.material.uniforms.uScale.value = root.innerHeight * 0.5;
    }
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
      if (tw.q) {
        const bq = tw.obj.userData && tw.obj.userData.baseQuat;
        if (bq) bq.slerp(tw.q, Math.min(1, dt * 9));
        else tw.obj.quaternion.slerp(tw.q, Math.min(1, dt * 9));
      }
      if (k >= 1) tweens.splice(i, 1);
    }

    // Покачивание кораблей
    if (playerShip) {
      applyYaw(playerShip, Math.sin(time * 0.6) * 0.14);
      const halo = playerShip.userData.halo;
      if (halo) {
        const s = 1 + Math.sin(time * 2.4) * 0.1;
        halo.scale.set(s, s, 1);
        halo.material.opacity = 0.22 + Math.sin(time * 2.4) * 0.1;
      }
      animateShip(playerShip, 0);
      Object.keys(aiShips).forEach((k, i) => { if (aiShips[k].visible) animateShip(aiShips[k], i + 1); });
    }
    Object.keys(aiShips).forEach((k, i) => {
      const s = aiShips[k];
      if (!s.visible) return;
      applyYaw(s, Math.sin(time * 0.5 + i) * 0.16);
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
    _camDir.copy(SF.camera.camera.position).normalize();
    Object.keys(unitMeshes).forEach((id, i) => {
      const m = unitMeshes[id];
      // Бейдж рисуется с depthTest:false и висел бы над обратной стороной планеты.
      // Сам юнит не скрываем: его всё равно перекрывает геометрия глобуса.
      if (m.userData.readyDot) {
        const facing = m.position.lengthSq() > 1e-6
          ? _uDir.copy(m.position).normalize().dot(_camDir) : 1;
        m.userData.readyDot.visible = facing > 0.06 && m.userData.readyDot.userData.want !== false;
      }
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
      applyYaw(m, ud.face === undefined ? Math.sin(time * 0.8 + i) * 0.1 : ud.face);

      if (ud.wheels) ud.wheels.forEach((w) => { w.rotation.x -= dt * (moving ? 11 : 0); });
      if (ud.rotors) ud.rotors.forEach((r) => { r.rotation.y += dt * 26; });
      if (ud.spinZ) ud.spinZ.forEach((o) => { o.rotation.z += dt * 1.5; });
      if (ud.spinY) ud.spinY.forEach((o) => { o.rotation.y += dt * 1.1; });
      if (ud.pulse) ud.pulse.mat.opacity = ud.pulse.base + Math.sin(time * 2.3 + i) * ud.pulse.amp;
      if (ud.flicker) {
        const f = ud.flicker;
        if (!f.base) f.base = f.mesh.material.color.clone();
        const k = 0.6 + 0.4 * Math.sin(time * 3.1 + i * 1.7);
        f.mesh.material.color.copy(f.base).multiplyScalar(f.dim + (1 - f.dim) * k);
      }
      if (ud.sway) ud.sway.obj.rotation.x = ud.sway.base + Math.sin(time * 1.4 + i) * ud.sway.amp;
      if (ud.leaves) ud.leaves.forEach((l, li) => { l.obj.rotation.z = l.base + Math.sin(time * 1.8 + li) * 0.12; });

      const bob = moving ? Math.abs(Math.sin(time * 11 + i)) * 0.03 : Math.sin(time * 2 + i) * 0.006;
      if (tw) {
        if (ud.baseDir) m.position.addScaledVector(ud.baseDir, bob * 0.5);
      } else if (ud.basePos && ud.baseDir) {
        m.position.copy(ud.basePos).addScaledVector(ud.baseDir, bob);
      } else if (ud.baseY !== undefined) {
        m.position.y = ud.baseY + bob;
      }
    });

    // Ночные огни: на теневой стороне планеты купола и маяки разгораются.
    // Свет следует за камерой, поэтому при вращении глобуса видно, как
    // города «просыпаются» на закате — без всякого цикла суток.
    if (colonyGroup && sunLight && colonyGroup.children.length) {
      _sunN.copy(sunLight.position).normalize();
      colonyGroup.children.forEach((c) => {
        const L = c.userData.lights;
        if (!L) return;
        const d = _cN.copy(c.position).normalize().dot(_sunN);
        const night = Math.min(1, Math.max(0, 0.16 - d * 1.6));
        L.dome.material.emissiveIntensity = 0.22 + night * 1.35;
        if (L.beacon) L.beacon.material.opacity = 0.45 + night * 0.55;
        if (L.light) L.light.intensity = 0.25 + night * 1.6;
      });
    }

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
    followSun();

    if (composer) composer.render();
    else renderer.render(scene, SF.camera.camera);

    adaptQuality(dt);
  }

  /** Солнце держим сбоку от камеры: игрок теперь свободно крутит планету,
   *  и при фиксированном свете половина карты уезжала в ночь и становилась
   *  нечитаемой. Смещение 35° оставляет мягкий терминатор у края диска. */
  const _sunDir = new THREE.Vector3();
  const _lastSunDir = new THREE.Vector3();
  const _sunN = new THREE.Vector3();
  const _cN = new THREE.Vector3();

  /** Пометить теневую карту к пересборке: свет/геометрия изменились. */
  function shadowDirty() {
    if (sunLight && sunLight.shadow) sunLight.shadow.needsUpdate = true;
  }

  function followSun() {
    if (!sunLight || !SF.camera || !SF.camera.camera) return;
    if (SF.camera.mode === 'space') return;
    _sunDir.copy(SF.camera.camera.position).normalize();
    if (_sunDir.lengthSq() < 1e-6) return;
    _sunDir.applyAxisAngle(UP, 0.92);
    _sunDir.y += 0.5;
    _sunDir.normalize();
    // Квантование по ~5°: пока камера стоит, теневой проход не выполняется вовсе.
    if (_lastSunDir.lengthSq() > 0 && _sunDir.dot(_lastSunDir) > 0.996) return;
    _lastSunDir.copy(_sunDir);
    sunLight.position.copy(_sunDir).multiplyScalar(60);
    shadowDirty();
  }

  /** Понижение качества, если на устройстве не тянет.
   *  Первые 10 секунд не трогаем: компиляция шейдеров и загрузка текстур дают
   *  ложные просадки, из-за которых картинка «моргала» и теряла цвет. */
  let badWindows = 0;
  let goodWindows = 0;
  let warmup = 0;
  let composerLevel = -1;
  /* ---------- качество графики (из настроек) ---------- */

  function applyQuality() {
    if (!renderer) return;
    const dpr = root.devicePixelRatio || 1;
    const pr = quality === 2 ? Math.min(2, dpr) : quality === 1 ? Math.min(1.35, dpr) : Math.min(1, dpr);
    renderer.setPixelRatio(pr);
    renderer.setSize(root.innerWidth, root.innerHeight, false);
    if (composer) composer.setSize(root.innerWidth, root.innerHeight);
    if (fxaaPass) fxaaPass.uniforms.uRes.value.set(root.innerWidth, root.innerHeight);

    const sun = scene && scene.children.find((o) => o.isDirectionalLight && o.castShadow !== undefined && o.shadow);
    if (cloudMesh) cloudMesh.visible = quality >= 1;
    renderer.shadowMap.enabled = quality > 0;
    if (sun) {
      sun.castShadow = quality > 0;
      const size = quality === 2 ? 2048 : 1024;
      if (sun.shadow.mapSize.width !== size) {
        sun.shadow.mapSize.width = size;
        sun.shadow.mapSize.height = size;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    }

    if (quality >= 1) {
      if ((!composer || composerLevel !== quality) && SF.camera.camera) setupPostProcessing(SF.camera.camera);
    } else {
      composer = null;
      bloomPass = null;
      fxaaPass = null;
      composerLevel = -1;
    }
    shadowDirty();

    // смена режима теней требует пересборки материалов
    if (scene) {
      scene.traverse((o) => {
        if (!o.material) return;
        const list = Array.isArray(o.material) ? o.material : [o.material];
        list.forEach((m) => { m.needsUpdate = true; });
      });
    }
  }

  /** Прогреть компиляцию шейдеров до первого кадра: иначе вход в миссию
   *  упирается в линковку 27 программ и первые кадры «залипают».
   *  @returns {number} сколько программ уже готово */
  function prewarm() {
    if (!renderer || !scene || !SF.camera || !SF.camera.camera) return 0;
    try { renderer.compile(scene, SF.camera.camera); } catch (e) { /* компилятор ругнулся — не повод падать */ }
    shadowDirty();
    return renderer.info && renderer.info.programs ? renderer.info.programs.length : 0;
  }

  function setQuality(q) {
    userQuality = q || 'auto';
    quality = userQuality === 'auto' || userQuality === 'high' ? 2 : userQuality === 'medium' ? 1 : 0;
    frameCount = 0;
    fpsClock = 0;
    badWindows = 0;
    applyQuality();
  }

  function setBrightness(v) {
    if (!renderer) return;
    renderer.toneMappingExposure = Math.max(0.2, Math.min(2.5, v || 1));
  }

  /** Подвести камеру к гексу (для кнопки «показать» в тревоге). */
  function focusTile(col, row) {
    const st = SF.game && SF.game.state;
    const t = st ? SF.state.tileAt(st, col, row) : null;
    const p = tilePoint(col, t ? tileTopY(t) : 0);
    if (SF.camera && SF.camera.focusOn) SF.camera.focusOn(p.x, p.y, p.z);
  }

  function setContrast(v) {
    const canvas = renderer && renderer.domElement;
    if (!canvas) return;
    const c = Math.max(0.5, Math.min(2, v || 1));
    canvas.style.filter = Math.abs(c - 1) < 0.01 ? '' : 'contrast(' + c.toFixed(2) + ')';
  }

  function adaptQuality(dt) {
    if (userQuality !== 'auto') return;   // ручной режим не переопределяем
    frameCount++;
    fpsClock += dt;
    warmup += dt;
    if (fpsClock < 2.5) return;
    const fps = frameCount / fpsClock;
    frameCount = 0;
    fpsClock = 0;
    if (warmup < 10) return;
    if (fps < 32) { badWindows++; goodWindows = 0; }
    else if (fps > 55) { goodWindows++; badWindows = 0; }
    else { badWindows = 0; goodWindows = 0; return; }

    if (badWindows >= 2 && quality > 0) {
      badWindows = 0; goodWindows = 0;
      quality--;
      applyQuality();
      return;
    }
    // Железо справилось: 5 окон подряд ≥ 55 fps — возвращаем качество.
    // Без этого один случайный провал навсегда оставлял игрока без bloom и с тенями 1024.
    if (goodWindows >= 5 && quality < 2) {
      goodWindows = 0;
      quality++;
      applyQuality();
    }
  }

  /* ================= пикинг ================= */

  /** Гекс, которым помечен объект (или его ближайший помеченный предок). */
  function pickOwner(obj) {
    let o = obj;
    while (o) {
      if (o.userData && o.userData.pick) return o.userData.pick;
      o = o.parent;
    }
    return null;
  }

  /** Видим ли объект с учётом всей цепочки родителей (raycaster игнорирует visible). */
  function shown(obj) {
    let o = obj;
    while (o) {
      if (o.visible === false) return false;
      o = o.parent;
    }
    return true;
  }

  let globeCenter = null;
  const _pv = new THREE.Vector3();
  const _pc = new THREE.Vector3();

  function terrainCenter() {
    if (globeCenter) return globeCenter;
    if (!terrain || !terrain.geometry) return null;
    if (!terrain.geometry.boundingSphere) terrain.geometry.computeBoundingSphere();
    globeCenter = terrain.geometry.boundingSphere.center.clone().applyMatrix4(terrain.matrixWorld);
    return globeCenter;
  }

  /** Лицевая ли точка планеты: у лимба луч проходит мимо шара и бьёт в гекс
   *  на ОБРАТНОЙ стороне — «кликаю в пустое место, выбирается далёкий гекс». */
  function facesCamera(point) {
    const cam = SF.camera.camera;
    const c = terrainCenter();
    if (!cam || !c) return true;
    _pv.copy(point).sub(c).normalize();
    _pc.copy(cam.position).sub(point).normalize();
    return _pv.dot(_pc) > 0.02;
  }

  function pickTile(clientX, clientY, state) {
    if (!terrain || mode !== 'mission') return null;
    const rc = SF.camera.raycasterFrom(clientX, clientY);
    // Всё, что стоит НАД рельефом, проверяем первым: иначе луч проходит мимо модели
    // и попадает в гекс ЗА ней — «кликаю по юниту, а выбирается соседний».
    const groups = [unitGroup, colonyGroup, improveGroup, outpostGroup, turretGroup];
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      if (!g || !g.visible || !g.children.length) continue;
      const hits = rc.intersectObjects(g.children, true);
      for (let i = 0; i < hits.length; i++) {
        if (!shown(hits[i].object) || !facesCamera(hits[i].point)) continue;
        const p = pickOwner(hits[i].object);
        if (p) return state.tiles[SF.state.idx(p.col, p.row)] || null;
      }
    }
    const hits = rc.intersectObject(terrain, false);
    for (let i = 0; i < hits.length; i++) {
      if (!facesCamera(hits[i].point)) continue;
      const face = hits[i].faceIndex;
      const idx = Math.floor(face / TRIS_PER_TILE);
      return state.tiles[idx] || null;
    }
    return null;
  }

  SF.render3d = {
    init, resize, tick,
    // билдеры моделей — для 3D-кодека
    builders: {
      unit: (type, color, accent) => makeUnitMesh(type, color, accent),
      improvement: (key, lvl) => makeImprovementMesh(key, lvl),
      ship: (color, accent, drones) => makeShip(color, accent, drones),
      colony: (color, glow) => makeColony(color, glow)
    },
    team: () => TEAM,
    buildScene, buildProps, buildUnits, syncUnits, syncImprovements, syncOutposts, syncRewards, syncTurrets,
    refreshTile, refreshAll, refreshAllColors, setFogTargets,
    setSelection, setHover, tileToScreen, clearRange, setMoveRange, setAttackTargets, burstAt, pickTile,
    showGalaxy, showMission,
    setQuality, setBrightness, setContrast, focusTile, applyPlanetTheme,
    prewarm, shadowDirty,
    makeSky: (key, theme, opts) => skyTexture(key, theme, opts),   // панорама нужна и экрану орбиты
    get scene() { return scene; },
    get renderer() { return renderer; },
    get terrain() { return terrain; },
    get envDebug() { return { env: !!envMap, intensity: 0.3 }; },
    get skyDebug() { return lastSky; },
    get particleDebug() {
      return {
        dust: !!dust, far: !!dustFar, meteors: meteors ? meteors.length : 0,
        kind: particleKind, on: particlesOn,
        pos: dust ? [dust.geometry.attributes.position.getX(0), dust.geometry.attributes.position.getY(0)] : null
      };
    },
  };
})(window);
