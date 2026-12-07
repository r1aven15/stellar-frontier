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

  const cur = { yaw: Math.PI / 4, pitch: CONFIG.CAM_PITCH_START, dist: CONFIG.CAM_DIST };
  const dst = { yaw: Math.PI / 4, pitch: CONFIG.CAM_PITCH_START, dist: CONFIG.CAM_DIST };
  const target = new THREE.Vector3(0, 0, 0);
  const targetDst = new THREE.Vector3(0, 0, 0);

  // Половина размеров карты в мировых единицах — панорама не уходит в пустоту.
  let mapHalfX = 11.7, mapHalfZ = 8.3;
  let onTap = null;

  function init(canvas) {
    canvasEl = canvas;
    camera = new THREE.PerspectiveCamera(42, root.innerWidth / root.innerHeight, 0.1, 500);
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

  function focusOn(x, z, instant) {
    stopInertia();
    targetDst.set(x, 0, z);
    if (camera) clampTarget();
    if (instant) target.copy(targetDst);
  }

  /** В портретной ориентации отодвигаем камеру, иначе видно слишком мало карты. */
  function aspectFactor() {
    if (!camera || camera.aspect >= 1) return 1;
    return Math.min(1.8, Math.pow(1 / camera.aspect, 0.55));
  }

  function apply() {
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
    cur.yaw += (dst.yaw - cur.yaw) * k;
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

  function zoomBy(factor) {
    dst.dist = Math.max(CONFIG.CAM_MIN_DIST, Math.min(CONFIG.CAM_MAX_DIST, dst.dist * factor));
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
    const l = limits();
    targetDst.x = Math.max(-l.x, Math.min(l.x, targetDst.x));
    targetDst.z = Math.max(-l.z, Math.min(l.z, targetDst.z));
  }

  /** Инерция после свайпа: мир продолжает ехать и плавно останавливается. */
  const panVel = { x: 0, z: 0 };
  let panAt = 0;
  let lastPanAt = 0;

  function panPixels(dx, dy) {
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

  function stopInertia() { panVel.x = 0; panVel.z = 0; }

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
      if (pointers.size === 1) {
        mode = (e.button === 2 || e.shiftKey) ? 'rotate' : 'pan';
        drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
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
          // Два пальца ещё и крутят карту — угол между ними задаёт поворот.
          let da = ang - pinchAngle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          if (Math.abs(da) < 0.6) dst.yaw += da;
        }
        pinch = d;
        pinchAngle = ang;
        return;
      }
      if (!drag) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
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
      if (drag && !multi && drag.moved < 7 && e.type === 'pointerup' && drag.button === 0) {
        if (onTap) onTap(e.clientX, e.clientY);
      }
      if (pointers.size === 0) { drag = null; multi = false; }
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
    dst.pitch = Math.max(CONFIG.CAM_PITCH_MIN, Math.min(CONFIG.CAM_PITCH_MAX, pitch));
    dst.dist = Math.max(CONFIG.CAM_MIN_DIST, Math.min(CONFIG.CAM_MAX_DIST, dist));
  }

  SF.camera = {
    init, resize, update, rotate, zoomBy, focusOn, setBounds, onTapTile, shake,
    raycasterFrom, setView,
    get camera() { return camera; },
    get yaw() { return cur.yaw; },
    get dist() { return cur.dist; }
  };
})(window);
