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

  let bounds = 12;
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

  function setBounds(v) { bounds = v; }

  function focusOn(x, z, instant) {
    targetDst.set(x, 0, z);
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
    cur.yaw += (dst.yaw - cur.yaw) * k;
    cur.pitch += (dst.pitch - cur.pitch) * k;
    cur.dist += (dst.dist - cur.dist) * k;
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

  function panPixels(dx, dy) {
    // скорость панорамы зависит от зума
    const scale = dst.dist / CONFIG.CAM_DIST * CONFIG.PAN_SPEED * 0.028;
    const cosY = Math.cos(dst.yaw), sinY = Math.sin(dst.yaw);
    // экранные dx/dy → мировые
    const wx = dx * cosY + dy * sinY;
    const wz = -dx * sinY + dy * cosY;
    targetDst.x = Math.max(-bounds, Math.min(bounds, targetDst.x - wx * scale));
    targetDst.z = Math.max(-bounds, Math.min(bounds, targetDst.z - wz * scale));
  }

  function bindInput() {
    const pointers = new Map();
    let drag = null;
    let pinch = 0;
    let mode = 'pan';

    canvasEl.addEventListener('contextmenu', (e) => e.preventDefault());

    canvasEl.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        mode = (e.button === 2 || e.shiftKey) ? 'rotate' : 'pan';
        drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button };
      }
      try { canvasEl.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });

    canvasEl.addEventListener('pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size >= 2) {
        const ids = Array.from(pointers.keys());
        const a = pointers.get(ids[0]), b = pointers.get(ids[1]);
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoomBy(pinch / d);
        pinch = d;
        return;
      }
      if (!drag) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (mode === 'rotate') {
        dst.yaw += dx * 0.006;
      } else {
        panPixels(dx, dy);
      }
    });

    function up(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (drag && drag.moved < 7 && e.type === 'pointerup' && drag.button === 0) {
        if (onTap) onTap(e.clientX, e.clientY);
      }
      if (pointers.size === 0) drag = null;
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
