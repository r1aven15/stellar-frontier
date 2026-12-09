/* ============================================================
   Stellar Frontier: Exodus — точка входа
   Загрузка, игровой цикл, обработка фатальных ошибок.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  let last = 0;
  let running = false;

  function fatal(message) {
    const el = document.getElementById('fatal');
    if (!el) return;
    el.style.display = 'flex';
    el.innerHTML = '<div><b>Не удалось запустить игру</b><br><span>' + message + '</span></div>';
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    try {
      SF.render3d.tick(dt);
    } catch (e) {
      running = false;
      fatal(String(e && e.message ? e.message : e));
      throw e;
    }
    if (running) root.requestAnimationFrame(loop);
  }

  function boot() {
    if (!root.THREE) {
      fatal('Three.js не загрузился. Проверьте интернет — библиотека грузится с CDN.');
      return;
    }
    const canvas = document.getElementById('scene');
    try {
      SF.render3d.init(canvas);
      if (SF.settings) SF.settings.apply();
      SF.camera.setMode('space');
      SF.camera.setBounds({ x: SF.CONFIG.COLS * 0.84, z: SF.CONFIG.ROWS * 0.69 });

      SF.camera.onTapTile((x, y) => {
        const st = SF.game.state;
        if (!st || st.screen !== 'mission') return;
        const tile = SF.render3d.pickTile(x, y, st);
        if (tile) SF.game.clickTile(tile);
      });

      // Подсветка гекса под курсором. На тач-устройствах не нужна, а рейкаст
      // на каждом пикселе движения — расточителен, поэтому 18 раз в секунду.
      let lastHover = 0;
      canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const now = performance.now();
        if (now - lastHover < 55) return;
        lastHover = now;
        const st = SF.game.state;
        if (!st || st.screen !== 'mission') { SF.render3d.setHover(null); return; }
        SF.render3d.setHover(SF.render3d.pickTile(e.clientX, e.clientY, st));
      });
      canvas.addEventListener('pointerleave', () => SF.render3d.setHover(null));

      const saved = SF.state.load();
      SF.game.init(saved);

      const f = document.getElementById('fatal');
      if (f) f.style.display = 'none';

      running = true;
      root.requestAnimationFrame((t) => { last = t; loop(t); });
    } catch (e) {
      fatal(String(e && e.message ? e.message : e));
      throw e;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
