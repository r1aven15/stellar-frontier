/* ============================================================
   Stellar Frontier: Exodus — камера
   Панорама drag, зум колесом/пинчем, поворот Q/E и правой кнопкой.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const THREE = root.THREE;
  const { CONFIG } = SF;

  let camera = null;
  let canvasEl = null;

  // В режиме глобуса pitch — это широта камеры (а не наклон взгляда):
  // камера всегда стоит на радиусе планеты, поэтому шар крутится вокруг центра.
  // Стартовая дистанция пропорциональна радиусу планеты: большая карта —
  // камера дальше, иначе шар занимает весь экран.
  const CAM0 = CONFIG.CAM_DIST * Math.max(1, ((SF.hex && SF.hex.GLOBE) ? SF.hex.GLOBE.R : 5.76) / 5.76);
  const cur = { yaw: Math.PI / 4, pitch: CONFIG.CAM_PITCH_START, dist: CAM0 };
  const dst = { yaw: Math.PI / 4, pitch: CONFIG.CAM_PITCH_START, dist: CAM0 };
  const LAT_MAX = 78 * Math.PI / 180;
  const spinVel = { yaw: 0, lat: 0 };
  let dragging = false;
  let lastSpinAt = 0;
  const target = new THREE.Vector3(0, 0, 0);
  const targetDst = new THREE.Vector3(0, 0, 0);

  // Половина размеров карты в мировых единицах — панорама не уходит в пустоту.
  let mapHalfX = 11.7, mapHalfZ = 8.3;
  let onTap = null;
  let viewMode = 'globe';   // 'globe' — камера вокруг планеты, 'space' — галактика

  function setMode(m) {
    viewMode = m === 'space' ? 'space' : 'globe';
    stopInertia();
  }

  function globeR() {
    return (SF.hex && SF.hex.GLOBE) ? SF.hex.GLOBE.R : 6;
  }

  function init(canvas) {
    canvasEl = canvas;
    camera = new THREE.PerspectiveCamera(42, root.innerWidth / root.innerHeight, 0.1, 900);
    camera.position.set(0, 20, 20);
    resize();
    bindInput();
    return camera;
  }

  function resize() {
    if (!camera) return;
    camera.aspect = root.innerWidth / root.innerHeight;
    camera.updateProjectionMatrix();
  }

  /** Границы панорамы: число (квадрат) или {x, z} — половина размера карты. */
  function setBounds(v) {
    if (typeof v === 'number') { mapHalfX = mapHalfZ = v; return; }
    mapHalfX = v.x; mapHalfZ = v.z;
  }

  /** Навести камеру на точку мира (x, y, z) — на глобусе это точка на поверхности. */
  function focusOn(x, y, z, instant) {
    if (typeof z === 'boolean') { instant = z; z = 0; }      // старый вызов (x, z, instant)
    if (y === undefined) y = 0;
    stopInertia();
    if (viewMode === 'globe') {
      // На глобусе «навести камеру» = встать на радиус над нужной точкой.
      const p = new THREE.Vector3(x, y, z || 0);
      const l = p.length();
      if (l > 1e-4) {
        p.multiplyScalar(1 / l);
        dst.yaw = Math.atan2(p.z, p.x);
        dst.pitch = clampLat(Math.asin(Math.max(-1, Math.min(1, p.y))));
      }
      if (instant) { cur.yaw = dst.yaw; cur.pitch = dst.pitch; }
      return;
    }
    targetDst.set(x, y, z || 0);
    if (instant) target.copy(targetDst);
  }

  function clampLat(v) { return Math.max(-LAT_MAX, Math.min(LAT_MAX, v)); }

  /** Прижать точку к поверхности планеты. */
  function projectToGlobe(v) {
    const R = globeR();
    const l = v.length();
    if (l < 1e-4) { v.set(0, R, 0); return; }
    v.multiplyScalar(R / l);
  }

  /** В портретной ориентации отодвигаем камеру, иначе видно слишком мало карты. */
  function aspectFactor() {
    if (!camera || camera.aspect >= 1) return 1;
    return Math.min(1.8, Math.pow(1 / camera.aspect, 0.55));
  }

  /** На вертикальном экране шар должен влезать по ширине — иначе он обрезан. */
  function globeFit() {
    if (!camera || camera.aspect >= 1) return 1;
    const R = globeR();
    const vfov = camera.fov * Math.PI / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    // Камера радиальная: чтобы шар влез по узкой стороне, нужно d >= R/sin(fov/2).
    const need = (R * 1.06) / Math.sin(Math.min(vfov, hfov) / 2);
    return Math.max(1, Math.min(2.6, need / (R * 3.0)));
  }

  function apply() {
    if (viewMode === 'globe') {
      // Камера на радиусе планеты, взгляд в центр: точка под камерой всегда
      // в центре экрана, и планета вращается «в себе», без точки-шарнира.
      const d = cur.dist * globeFit();
      const cp = Math.cos(cur.pitch), sp = Math.sin(cur.pitch);
      camera.position.set(Math.cos(cur.yaw) * cp * d, sp * d, Math.sin(cur.yaw) * cp * d);
      camera.lookAt(0, 0, 0);
      return;
    }
    const d = cur.dist * aspectFactor();
    const cp = Math.cos(cur.pitch), sp = Math.sin(cur.pitch);
    camera.position.set(
      target.x + Math.cos(cur.yaw) * d * cp,
      target.y + d * sp,
      target.z + Math.sin(cur.yaw) * d * cp
    );
    camera.lookAt(target);
  }

  function update(dt) {
    const k = 1 - Math.pow(1 - CONFIG.CAM_LERP, dt * 60);
    if (camera) clampTarget();
    if (viewMode === 'globe' && !dragging && (spinVel.yaw || spinVel.lat)) {
      dst.yaw += spinVel.yaw * dt;
      dst.pitch = clampLat(dst.pitch + spinVel.lat * dt);
      const decay = Math.pow(0.015, dt);
      spinVel.yaw *= decay;
      spinVel.lat *= decay;
      if (Math.abs(spinVel.yaw) < 0.04 && Math.abs(spinVel.lat) < 0.04) stopInertia();
    }
    // yaw переходит через ±π — идём коротким путём, иначе камера мотается кругом.
    let dyaw = dst.yaw - cur.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    cur.yaw += dyaw * k;
    cur.pitch += (dst.pitch - cur.pitch) * k;
    cur.dist += (dst.dist - cur.dist) * k;
    if (panVel.x || panVel.z) {
      targetDst.x += panVel.x * dt;
      targetDst.z += panVel.z * dt;
      clampTarget();
      const decay = Math.pow(0.0008, dt);
      panVel.x *= decay;
      panVel.z *= decay;
      if (Math.abs(panVel.x) < 0.15 && Math.abs(panVel.z) < 0.15) stopInertia();
    }
    target.lerp(targetDst, k);
    apply();
    if (shakeAmt > 0.001) {
      shakeAmt *= Math.pow(0.001, dt);
      camera.position.x += (Math.random() - 0.5) * shakeAmt;
      camera.position.y += (Math.random() - 0.5) * shakeAmt * 0.6;
      camera.position.z += (Math.random() - 0.5) * shakeAmt;
    }
  }

  function rotate(dir) {
    dst.yaw += dir * Math.PI / 6;
  }

  /** Короткая тряска камеры при попадании. */
  let shakeAmt = 0;
  function shake(v) { shakeAmt = Math.max(shakeAmt, v || 0.4); }

  /** Дистанция «по умолчанию» для текущего радиуса планеты. */
  function globeDist() { return CONFIG.CAM_DIST * Math.max(1, globeR() / 5.76); }

  function distRange() {
    if (viewMode !== 'globe') return [CONFIG.CAM_MIN_DIST, CONFIG.CAM_MAX_DIST];
    const R = globeR();
    return [R * 1.45, R * 6.5];
  }

  function zoomBy(factor) {
    const [lo, hi] = distRange();
    dst.dist = Math.max(lo, Math.min(hi, dst.dist * factor));
  }

  /** Радианы поворота планеты на пиксель протяжки пальцем. */
  function globeAngPerPixel() {
    const R = globeR();
    const d = Math.max(R * 0.06, cur.dist * globeFit() - R);
    const h = root.innerHeight || 800;
    const wpp = (2 * d * Math.tan((camera.fov * Math.PI) / 180 / 2)) / h;
    return (wpp / R) * CONFIG.PAN_SPEED;
  }

  /** Сколько мировых единиц приходится на один пиксель экрана. */
  function worldPerPixel() {
    const d = dst.dist * aspectFactor();
    const h = root.innerHeight || 800;
    return (2 * d * Math.tan((camera.fov * Math.PI / 180) / 2)) / h;
  }

  /** Насколько можно уехать, чтобы карта всё ещё заполняла экран. */
  function limits() {
    const d = dst.dist * aspectFactor();
    const halfH = d * Math.tan((camera.fov * Math.PI) / 360);
    const halfW = halfH * camera.aspect;
    const zScale = 1 / Math.max(0.5, Math.sin(Math.max(0.3, cur.pitch)));
    // Свободный ход — до края карты. Раньше вычиталась почти вся видимая
    // область, и на обычном зуме оставалось ~2 юнита: карта «прилипала»
    // и на краю съезжала вбок вместо того, чтобы идти за пальцем.
    return {
      x: Math.max(mapHalfX * 0.55, mapHalfX - halfW * 0.5),
      z: Math.max(mapHalfZ * 0.55, mapHalfZ - halfH * zScale * 0.5)
    };
  }

  function clampTarget() {
    if (viewMode === 'globe') { dst.pitch = clampLat(dst.pitch); return; }
    const l = limits();
    targetDst.x = Math.max(-l.x, Math.min(l.x, targetDst.x));
    targetDst.z = Math.max(-l.z, Math.min(l.z, targetDst.z));
  }

  /** Инерция после свайпа: мир продолжает ехать и плавно останавливается. */
  const panVel = { x: 0, z: 0 };
  let panAt = 0;
  let lastPanAt = 0;

  function panPixels(dx, dy) {
    if (viewMode === 'globe' && camera) {
      // Тянем палец вправо — поверхность едет вправо: камера уходит по долготе
      // назад. Скорость в радианах считается от пикселя на поверхности, поэтому
      // при приближении вращение становится точнее, а не «дёрганым».
      const ang = globeAngPerPixel();
      dst.yaw -= dx * ang;
      dst.pitch = clampLat(dst.pitch + dy * ang);
      const now = performance.now();
      const dtMs = Math.min(120, Math.max(10, now - lastSpinAt));
      lastSpinAt = now;
      spinVel.yaw = Math.max(-3, Math.min(3, (-dx * ang) / (dtMs / 1000) * 0.3));
      spinVel.lat = Math.max(-3, Math.min(3, (dy * ang) / (dtMs / 1000) * 0.3));
      return;
    }
    const wpp = worldPerPixel() * CONFIG.PAN_SPEED;
    const cosY = Math.cos(dst.yaw), sinY = Math.sin(dst.yaw);
    // По вертикали плоскость наклонена — чтобы палец «держал» гекс, делим на sin наклона.
    const kY = 0.74 / Math.max(0.45, Math.sin(Math.max(0.3, cur.pitch)));
    // Оси экрана: вправо = (sin yaw, -cos yaw), «в глубину» = (cos yaw, sin yaw).
    const wx = (dx * sinY + dy * cosY * kY) * wpp;
    const wz = (-dx * cosY + dy * sinY * kY) * wpp;
    targetDst.x -= wx;
    targetDst.z -= wz;
    clampTarget();

    // Инерция — от реальной скорости свайпа, а не «магические 60»:
    // иначе карта после отпускания уезжала в 2–3 раза дальше пальца.
    const now = performance.now();
    const dtMs = Math.min(120, Math.max(10, now - lastPanAt));
    lastPanAt = now;
    panVel.x = (-wx / (dtMs / 1000)) * 0.4;
    panVel.z = (-wz / (dtMs / 1000)) * 0.4;
    const sp = Math.hypot(panVel.x, panVel.z);
    const cap = 14;
    if (sp > cap) { panVel.x *= cap / sp; panVel.z *= cap / sp; }
    panAt = now;
  }

  function stopInertia() { panVel.x = 0; panVel.z = 0; spinVel.yaw = 0; spinVel.lat = 0; }

  function bindInput() {
    const pointers = new Map();
    let drag = null;
    let pinch = 0;
    let pinchAngle = 0;
    let multi = false;   // жест двумя пальцами — тап по нему не срабатывает
    let mode = 'pan';

    canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

    canvasEl.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragging = true;
      lastSpinAt = performance.now();
      if (pointers.size === 1) {
        mode = (e.button === 2 || e.shiftKey) ? 'rotate' : 'pan';
        drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button, maxD: 0, t: performance.now() };
        multi = false;
        stopInertia();
      } else {
        multi = true;
      }
      try { canvasEl.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });

    canvasEl.addEventListener('pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size >= 2) {
        multi = true;
        const ids = Array.from(pointers.keys());
        const a = pointers.get(ids[0]), b = pointers.get(ids[1]);
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        if (pinch) {
          zoomBy(pinch / d);
          // Поворот двумя пальцами — только «чистый» твист: если расстояние
          // между пальцами почти не менялось. Иначе пинч и поворот дерутся
          // и планета крутится рывками («по-китайски»).
          const ratio = d / pinch;
          let da = ang - pinchAngle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          if (Math.abs(ratio - 1) < 0.015 && Math.abs(da) < 0.2) dst.yaw += da;
        }
        pinch = d;
        pinchAngle = ang;
        return;
      }
      if (!drag) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      // Считаем максимальный уход от точки нажатия: дрожание пальца на телефоне
      // легко даёт 10-15 px, и тап по гексу/юниту переставал срабатывать.
      drag.maxD = Math.max(drag.maxD, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
      if (mode === 'rotate') {
        dst.yaw += dx * 0.006;
      } else {
        panPixels(dx, dy);
        // панорама идёт за пальцем без задержки
        target.copy(targetDst);
      }
    });

    function up(e) {
      pointers.delete(e.pointerId);
      // Палец/мышь остановились перед отпусканием — инерции не нужно.
      if (e.type === 'pointercancel' || performance.now() - panAt > 110) stopInertia();
      else { panVel.x *= 0.3; panVel.z *= 0.3; }
      if (pointers.size < 2) { pinch = 0; pinchAngle = 0; }
      // Тап = отпустили почти там же, где нажали. Время не ограничиваем:
      // на телефоне палец часто лежит на гексе секунду-две перед отпусканием.
      // Гекс берём по точке нажатия: палец успевает уехать на соседний гекс.
      const isTap = drag && !multi && drag.button === 0 && e.type === 'pointerup' && drag.maxD < 16;
      if (isTap && onTap) onTap(drag.x, drag.y);
      if (pointers.size === 0) { drag = null; multi = false; dragging = false; }
    }
    canvasEl.addEventListener('pointerup', up);
    canvasEl.addEventListener('pointercancel', up);

    canvasEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 1.14 : 0.88);
    }, { passive: false });

    root.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'q') rotate(-1);
      if (k === 'e') rotate(1);
      if (k === 'w' || k === 'arrowup') panPixels(0, -60);
      if (k === 's' || k === 'arrowdown') panPixels(0, 60);
      if (k === 'a' || k === 'arrowleft') panPixels(-60, 0);
      if (k === 'd' || k === 'arrowright') panPixels(60, 0);
      if (k === 'z' || k === '-' || k === '_') zoomBy(0.88);
      if (k === 'x' || k === '+' || k === '=') zoomBy(1.14);
    });
  }

  /** Колбэк на «тап» (клик без перетаскивания). */
  function onTapTile(fn) { onTap = fn; }

  /** Перевести экранные координаты в луч. */
  function raycasterFrom(clientX, clientY) {
    const ndc = new THREE.Vector2(
      (clientX / root.innerWidth) * 2 - 1,
      -(clientY / root.innerHeight) * 2 + 1
    );
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    return rc;
  }

  function setView(pitch, dist) {
    const [lo, hi] = distRange();
    dst.dist = Math.max(lo, Math.min(hi, dist));
    // На глобусе широта камеры следует за точкой фокуса — pitch тут не нужен.
    if (viewMode === 'globe') return;
    dst.pitch = Math.max(CONFIG.CAM_PITCH_MIN, Math.min(CONFIG.CAM_PITCH_MAX, pitch));
  }

  SF.camera = {
    globeDist,
    init, resize, update, rotate, zoomBy, focusOn, setBounds, onTapTile, shake,
    raycasterFrom, setView, setMode, projectToGlobe,
    get camera() { return camera; },
    get mode() { return viewMode; },
    get yaw() { return cur.yaw; },
    get pitch() { return cur.pitch; },
    get dist() { return cur.dist; }
  };
})(window);
