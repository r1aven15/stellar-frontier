/* ============================================================
   Stellar Frontier: Exodus — точка входа
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  let last = 0;

  function loop(now) {
    root.requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (SF.render && SF.game.state) SF.render.tick(dt, SF.game.state);
  }

  function boot() {
    if (!root.THREE) {
      const el = document.getElementById('fatal');
      if (el) { el.style.display = 'flex'; el.textContent = 'Не удалось загрузить Three.js — проверьте подключение к интернету.'; }
      return;
    }

    SF.render.init(document.getElementById('scene'));
    SF.ui.init();
    SF.render.bindInput((pos) => SF.game.clickTile(pos));
    SF.game.startGalaxy();

    // Кнопка «Продолжить», если есть сохранённая миссия.
    const saved = SF.state.load();
    const btn = document.getElementById('btnContinue');
    if (saved && saved.mission && saved.mission.screen === 'mission' && btn) {
      btn.style.display = 'inline-flex';
      btn.onclick = () => {
        SF.game.audio.click();
        SF.game.continueMission(saved.mission);
      };
    }

    root.requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
