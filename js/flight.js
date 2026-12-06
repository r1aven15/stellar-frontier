/* ============================================================
   Stellar Frontier: Exodus — перелёт (мини-игра на canvas 2D)
   Ведёшь корабль пальцем/мышью, собираешь груз и кристаллы,
   уворачиваешься от астероидов. Долетел — высадился и колонизируешь
   с бонусом к стартовым ресурсам. Проиграть нельзя.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  const DIST = 7200;            // длина трассы, «км»
  const BASE_SPEED = 235;       // px/с без апгрейдов
  const SPEED_PER_LVL = 26;
  const SHIP_R = 13;

  /** Апгрейды корабля. Хранятся в galaxy.ship, валюта — galaxy.crystals. */
  const UPGRADES = [
    { id: 'engine', icon: '🔥', name: 'Двигатель', desc: 'Перелёт быстрее', max: 6 },
    { id: 'magnet', icon: '🧲', name: 'Магнит', desc: 'Шире радиус сбора', max: 6 },
    { id: 'cargo', icon: '📦', name: 'Трюм', desc: '+15% к добыче', max: 6 },
    { id: 'shield', icon: '🛡', name: 'Щит', desc: 'Меньше потерь от камней', max: 6 }
  ];

  const upgradeCost = (lvl) => Math.round(25 * Math.pow(1.6, lvl));

  let canvas = null;
  let ctx = null;
  let screenEl = null;
  let W = 800, H = 600, dpr = 1;
  let bgGrad = null;
  let raf = 0, lastT = 0, running = false;
  let run = null;
  let paused = false;
  let shopReturn = 'fly';   // откуда открыт магазин: 'fly' | 'brief'
  let planetId = null;
  let opts = {};
  let onExit = null;

  /* ---------------- утилиты ---------------- */

  const rnd = (a, b) => a + Math.random() * (b - a);
  const rndi = (a, b) => Math.floor(rnd(a, b + 1));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function galaxy() {
    const st = SF.game.state;
    return (st && st.galaxy) || null;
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
    ctx = canvas.getContext('2d');

    const shop = document.getElementById('flyShop');
    if (shop) shop.onclick = () => { if (SF.game.audio) SF.game.audio.click(); showShop('fly'); };
  }

  function resize() {
    if (!canvas) return;
    dpr = Math.min(1.75, root.devicePixelRatio || 1);
    W = screenEl.clientWidth || root.innerWidth;
    H = screenEl.clientHeight || root.innerHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgGrad = null;
    if (run) run.ship.y = clamp(run.ship.y, 40, H - 40);
  }

  /* ---------------- запуск / остановка ---------------- */

  function open(id, o) {
    planetId = id;
    opts = o || {};
    if (!screenEl) buildScreen();
    if (!screenEl) return;
    SF.ui.showScreen('flight');
    resize();

    run = {
      world: 0,
      ship: { y: H * 0.55, x: W * 0.28, ty: H * 0.55, tx: W * 0.28 },
      objs: [],
      parts: [],
      cargo: { metal: 0, bio: 0, sci: 0 },
      gems: 0,
      invuln: 0,
      shake: 0,
      flash: 0,
      nextSpawn: 220,
      phase: 'fly',
      stars: makeStars()
    };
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

  function close() {
    running = false;
    root.cancelAnimationFrame(raf);
    raf = 0;
    unbindInput();
    hideOverlay();
  }

  function isOpen() { return running; }

  root.addEventListener('resize', () => { if (running) resize(); });

  /* ---------------- звёзды ---------------- */

  function makeStars() {
    const layers = [];
    for (let l = 0; l < 3; l++) {
      const arr = [];
      const n = Math.round((W * H) / (26000 - l * 7000));
      for (let i = 0; i < n; i++) {
        arr.push({ x: Math.random() * W, y: Math.random() * H, r: 0.6 + l * 0.5, a: 0.25 + l * 0.28 });
      }
      layers.push(arr);
    }
    return layers;
  }

  /* ---------------- ввод ---------------- */

  let bound = false;
  let pointerDown = false;

  function onPointer(e) {
    if (!run || run.phase !== 'fly') return;
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    run.ship.tx = clamp(px, W * 0.1, W * 0.62);
    run.ship.ty = clamp(py, 46, H - 46);
    pointerDown = true;
  }

  function onPointerUp() { pointerDown = false; }

  function onKey(e) {
    if (!run || run.phase !== 'fly') return;
    const k = e.key.toLowerCase();
    const step = 60;
    if (k === 'w' || k === 'arrowup') run.ship.ty = clamp(run.ship.ty - step, 46, H - 46);
    else if (k === 's' || k === 'arrowdown') run.ship.ty = clamp(run.ship.ty + step, 46, H - 46);
    else if (k === 'a' || k === 'arrowleft') run.ship.tx = clamp(run.ship.tx - step, W * 0.1, W * 0.62);
    else if (k === 'd' || k === 'arrowright') run.ship.tx = clamp(run.ship.tx + step, W * 0.1, W * 0.62);
    else return;
    e.preventDefault();
  }

  function bindInput() {
    if (bound) return;
    canvas.addEventListener('pointerdown', onPointer);
    canvas.addEventListener('pointermove', onPointer);
    root.addEventListener('pointerup', onPointerUp);
    root.addEventListener('keydown', onKey);
    bound = true;
  }

  function unbindInput() {
    if (!bound || !canvas) return;
    canvas.removeEventListener('pointerdown', onPointer);
    canvas.removeEventListener('pointermove', onPointer);
    root.removeEventListener('pointerup', onPointerUp);
    root.removeEventListener('keydown', onKey);
    bound = false;
  }

  /* ---------------- игровой цикл ---------------- */

  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.1, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    if (!paused && run) update(dt);
    if (run) draw(dt);
    raf = root.requestAnimationFrame(loop);
  }

  function speed() {
    const s = shipState();
    return BASE_SPEED + (s.engine || 0) * SPEED_PER_LVL;
  }

  function update(dt) {
    const s = shipState();
    const sp = speed();
    run.world += sp * dt;

    // Корабль плавно летит за пальцем.
    const k = 1 - Math.pow(0.0006, dt);
    run.ship.y += (run.ship.ty - run.ship.y) * k;
    run.ship.x += (run.ship.tx - run.ship.x) * k;

    if (run.invuln > 0) run.invuln -= dt;
    if (run.shake > 0) run.shake = Math.max(0, run.shake - dt * 40);
    if (run.flash > 0) run.flash = Math.max(0, run.flash - dt * 2.4);

    // Спавн.
    while (run.nextSpawn < run.world + W + 160) {
      spawn(run.nextSpawn);
      run.nextSpawn += rnd(60, 170);
    }

    // Движение объектов и столкновения.
    const sx = run.ship.x;
    const sy = run.ship.y;
    const magnet = 12 + (s.magnet || 0) * 10;
    const cargoMul = 1 + (s.cargo || 0) * 0.15;
    const shield = Math.max(0.06, 0.3 - (s.shield || 0) * 0.04);

    for (let i = run.objs.length - 1; i >= 0; i--) {
      const o = run.objs[i];
      const ox = o.x - run.world + W * 0.28;
      if (ox < -120) { run.objs.splice(i, 1); continue; }
      if (o.dead) continue;

      const dx = ox - sx, dy = o.y - sy;
      const d2 = dx * dx + dy * dy;

      // Груз мягко подтягивается к кораблю — целиться точно не нужно.
      if (o.kind !== 'rock') {
        const pull = 1 - Math.min(1, Math.sqrt(d2) / (150 + (s.magnet || 0) * 22));
        if (pull > 0) {
          o.y += (sy - o.y) * pull * 3.4 * dt;
          o.x += ((run.world + sx - W * 0.28) - o.x) * pull * 2.4 * dt;
        }
      }

      if (o.kind === 'rock') {
        const rr = o.r + SHIP_R;
        if (d2 < rr * rr && run.invuln <= 0) {
          o.dead = true;
          run.invuln = 1.3;
          run.shake = 1;
          run.flash = 1;
          loseCargo(shield);
          SF.game.audio.crash();
          burst(ox, o.y, 0xff8a5a, 18);
        }
      } else {
        const rr = o.r + SHIP_R + magnet;
        if (d2 < rr * rr) {
          o.dead = true;
          collect(o, cargoMul);
          burst(ox, o.y, o.color, 10);
        }
      }
    }

    // Частицы.
    for (let i = run.parts.length - 1; i >= 0; i--) {
      const p = run.parts[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) run.parts.splice(i, 1);
    }

    // Финиш.
    if (run.world >= DIST) arrive();

    paintHud();
  }

  function spawn(wx) {
    const r = Math.random();
    let kind = 'metal';
    if (r < 0.3) kind = 'rock';
    else if (r < 0.52) kind = 'metal';
    else if (r < 0.7) kind = 'bio';
    else if (r < 0.86) kind = 'sci';
    else kind = 'gem';

    // Груз чаще появляется в полосе вокруг корабля — так интереснее собирать.
    const nearShip = kind !== 'rock' && Math.random() < 0.75;
    const o = {
      kind,
      x: wx,
      y: nearShip ? clamp(run.ship.y + rnd(-240, 240), 70, H - 70) : rnd(70, H - 70),
      r: kind === 'rock' ? rnd(20, 36) : rnd(13, 17),
      rot: Math.random() * Math.PI,
      spin: rnd(-1.2, 1.2),
      dead: false,
      color: kind === 'metal' ? '#c9d6e6' : kind === 'bio' ? '#7df09a'
        : kind === 'sci' ? '#6fd8ff' : kind === 'gem' ? '#c9a4ff' : '#8a8f9a',
      shape: kind === 'rock' ? makeRockShape() : null
    };
    run.objs.push(o);
  }

  function makeRockShape() {
    const pts = [];
    const n = 7 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) pts.push(0.72 + Math.random() * 0.4);
    return pts;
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

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(40, 190);
      run.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(0.25, 0.6), color, r: rnd(1.5, 3.4) });
    }
  }

  /* ---------------- отрисовка ---------------- */

  function draw(dt) {
    if (!ctx) return;
    const shakeX = run.shake > 0 ? rnd(-8, 8) * run.shake : 0;
    const shakeY = run.shake > 0 ? rnd(-8, 8) * run.shake : 0;

    // Фон (градиент считается один раз на размер экрана)
    if (!bgGrad) {
      bgGrad = ctx.createLinearGradient(0, 0, W, H);
      bgGrad.addColorStop(0, '#070b18');
      bgGrad.addColorStop(0.5, '#0b1226');
      bgGrad.addColorStop(1, '#050810');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // Звёзды (параллакс)
    run.stars.forEach((layer, li) => {
      const speedK = 0.06 + li * 0.14;
      ctx.fillStyle = 'rgba(190, 220, 255, ' + layer[0].a + ')';
      layer.forEach((s) => {
        let x = s.x - (run.world * speedK) % (W + 60);
        if (x < -20) x += W + 60;
        ctx.globalAlpha = s.a;
        ctx.beginPath();
        ctx.arc(x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      });
    });
    ctx.globalAlpha = 1;

    // Планета назначения впереди
    const prog = clamp(run.world / DIST, 0, 1);
    const planetX = (DIST - run.world) * 0.9 + W * 0.28;
    if (planetX < W + 400) {
      const pr = 46 + prog * 340;
      const pg = ctx.createRadialGradient(planetX - pr * 0.3, H * 0.32 - pr * 0.3, pr * 0.1, planetX, H * 0.32, pr);
      pg.addColorStop(0, '#9fe8ff');
      pg.addColorStop(0.55, '#3f8fd8');
      pg.addColorStop(1, '#123a63');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(planetX, H * 0.32, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(150, 230, 255, .35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Объекты
    run.objs.forEach((o) => {
      const x = o.x - run.world + W * 0.28;
      if (x < -80 || x > W + 80 || o.dead) return;
      drawObject(o, x);
    });

    // Частицы
    run.parts.forEach((p) => {
      ctx.globalAlpha = clamp(p.life * 2, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    // Корабль
    drawShip(run.ship.x, run.ship.y, run.invuln > 0);

    ctx.restore();

    // Вспышка от удара
    if (run.flash > 0) {
      ctx.fillStyle = 'rgba(255, 90, 60, ' + (run.flash * 0.28) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawObject(o, x) {
    ctx.save();
    ctx.translate(x, o.y);
    ctx.rotate(o.rot);

    if (o.kind === 'rock') {
      ctx.fillStyle = '#6d7480';
      ctx.beginPath();
      o.shape.forEach((k, i) => {
        const a = (i / o.shape.length) * Math.PI * 2;
        const px = Math.cos(a) * o.r * k;
        const py = Math.sin(a) * o.r * k;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.beginPath();
      ctx.arc(o.r * 0.25, -o.r * 0.2, o.r * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-o.r * 0.3, o.r * 0.25, o.r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(200, 220, 255, .18)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else if (o.kind === 'metal') {
      ctx.fillStyle = o.color;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
        const px = Math.cos(a) * o.r, py = Math.sin(a) * o.r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    } else if (o.kind === 'bio') {
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, o.r * 0.62, o.r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -o.r * 0.9);
      ctx.lineTo(0, o.r * 0.9);
      ctx.stroke();
    } else if (o.kind === 'sci') {
      ctx.strokeStyle = o.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, o.r * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(111, 216, 255, .35)';
      ctx.beginPath();
      ctx.arc(0, 0, o.r * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = o.color;
      ctx.beginPath();
      ctx.moveTo(0, -o.r);
      ctx.lineTo(o.r * 0.72, 0);
      ctx.lineTo(0, o.r);
      ctx.lineTo(-o.r * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.65)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawShip(x, y, invuln) {
    ctx.save();
    ctx.translate(x, y);
    if (invuln && Math.floor(performance.now() / 90) % 2 === 0) ctx.globalAlpha = 0.45;

    // Пламя
    const fl = 16 + Math.random() * 12;
    const fg = ctx.createLinearGradient(-14, 0, -14 - fl, 0);
    fg.addColorStop(0, 'rgba(255, 220, 130, .95)');
    fg.addColorStop(0.5, 'rgba(255, 130, 60, .7)');
    fg.addColorStop(1, 'rgba(255, 60, 30, 0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-14, -6);
    ctx.lineTo(-14 - fl, 0);
    ctx.lineTo(-14, 6);
    ctx.closePath();
    ctx.fill();

    // Корпус
    ctx.fillStyle = '#dfe9f7';
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(-6, -11);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-6, 11);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#59e0ff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Кабина
    ctx.fillStyle = '#3fc9f0';
    ctx.beginPath();
    ctx.arc(4, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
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

  /* ---------------- оверлеи: магазин и прибытие ---------------- */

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
    const close = document.getElementById('flyCloseShop');
    if (close) close.onclick = () => {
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
      SF.game.landFromFlight(planetId, cargo, opts);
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
