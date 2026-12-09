/* ============================================================
   Stellar Frontier: Exodus — обучение «Первая экспедиция»
   Восемь шагов, каждый заканчивается действием игрока.
   Подсказка подсвечивает элемент, но не блокирует клики.
   Шаг терраформирования подстраивается под планету: если атмосферы
   не хватает — ведёт к «Озеленить», если жарко — к «Охладить» и т.д.
   Прохождение хранится в настройках, перезапуск — из меню.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;
  const STORE_KEY = 'tutorialDone';

  let idx = -1;
  let active = false;
  let base = null;
  let layer = null;
  let spot = null;
  let card = null;
  let timer = 0;
  let placedKey = '';
  let curAnchor = '';
  let curSig = '';

  function snapshot(state) {
    return { shipCol: state.ship.col, shipRow: state.ship.row, turn: state.turn };
  }

  /** Что именно мешает колонизации — от этого зависит текст и кнопка. */
  function blockers(st) {
    const c = SF.state.canColonize(st);
    const p = st.planet;
    if (!c.atmoOk) {
      return {
        key: 'atmo',
        act: 'green',
        text: 'Атмосфера ' + p.atmo.toFixed(1).replace('.', ',') + ' из 3,0. Откройте гекс пустыни и нажмите ' +
          '«🌱 Озеленить» — каждое озеленение даёт +0.4 атмосферы. Работы на разных гексах идут ' +
          'параллельно, так что ставьте сразу на нескольких.'
      };
    }
    if (!c.tempOk) {
      const hot = p.temp > SF.CONFIG.TARGET_TEMP;
      return {
        key: 'temp',
        act: hot ? 'cool' : 'heat',
        text: 'Температура ' + Math.round(p.temp) + 'K, цель ' + SF.CONFIG.TARGET_TEMP + 'K. ' +
          (hot ? 'Нажмите «❄️ Охладить»' : 'Нажмите «🔥 Нагреть»') +
          ' — каждый раз по 9K, применяется сразу.'
      };
    }
    return {
      key: 'rad',
      act: 'cleanse',
      text: 'Радиация ' + Math.round(p.rad) + ', предел ' + SF.CONFIG.RAD_MAX_COLONY + '. ' +
        'Нажмите «🧪 Очистить» на токсичном гексе — минус 9 радиации за работу.'
    };
  }

  const STEPS = [
    {
      id: 'intro',
      title: 'Высадка на Кеплер-442b',
      text: 'Вы — командир «Звёздного рубежа». Задача партии: сделать планету пригодной, ' +
        'основать колонию и построить космодром, чтобы улететь к следующей.\n' +
        'Первые шаги — в этом обучении.',
      info: true,
      next: 'Начать'
    },
    {
      id: 'move',
      title: 'Корабль летает по гексам',
      text: 'Кликните по соседнему гексу — корабль перелетит и потратит ⚡ энергию. ' +
        'Она восстанавливается каждый ход, а дальние гексы стоят дороже.',
      docked: 'Кликните по соседнему гексу рядом с кораблём',
      done: (st) => st.ship.col !== base.shipCol || st.ship.row !== base.shipRow
    },
    {
      id: 'tile',
      title: 'Осмотрите гекс',
      text: 'Клик по гексу открывает панель: тип, залежь ⛓/🌿 и её запас, кнопки терраформирования. ' +
        'Серые залежи не разведаны — их вскрывает разведчик.',
      docked: 'Кликните по любому гексу — откроется панель',
      anchor: '#tilePanel.on',
      done: () => !!document.querySelector('#tilePanel.on')
    },
    {
      id: 'terraform',
      title: 'Сначала — терраформирование',
      text: 'Колонии нужна пригодная планета.',
      docked: 'Кнопки терраформирования — в панели гекса',
      anchor: '[data-act]',
      dynamic: (st) => {
        const b = blockers(st);
        return { text: b.text, anchor: '[data-act="' + b.act + '"]', key: b.key };
      },
      done: (st) => SF.state.canColonize(st).ok
    },
    {
      id: 'colony',
      title: 'Основать колонию',
      text: 'Планета готова: атмосфера, температура и радиация в норме. ' +
        'Кнопка «Основать колонию» даёт ресурсы, кристаллы и первую эпоху.',
      docked: 'Откройте панель гекса под кораблём — там кнопка колонии',
      anchor: '#btnColony',
      done: (st) => !!st.colony
    },
    {
      id: 'pump',
      title: 'Вода — топливо жизни',
      text: 'Фермы пьют воду 💧, и без полива урожай падает вдвое. ' +
        'Постройте водокачку: +3 воды в ход и +10 к запасу. Счётчик в HUD краснеет, ' +
        'когда воды меньше суточной нормы.',
      docked: 'В панели колонии найдите «Водокачка»',
      anchor: '[data-build="pump"]',
      done: (st) => !!(st.colony && st.colony.buildings.pump > 0)
    },
    {
      id: 'turn',
      title: 'Ход — это экономика',
      text: '«Следующий ход» приносит ресурсы, достраивает работы и заряжает корабль. ' +
        'Сделайте два хода — увидите, как колония живёт сама.',
      docked: 'Нажмите «Следующий ход» дважды',
      anchor: '#btnTurn',
      done: (st) => st.turn >= base.turn + 2
    },
    {
      id: 'finish',
      title: 'Дальше — сами',
      text: 'Эпохи 🕰 открывают постройки и юнитов, технологии 🔬 дают пассивные бонусы, ' +
        'биржа 🛒 меняет излишки, специализация колонии усиливает экономику, ' +
        'а космодром 🚀 уносит к новой планете с резервом.\n' +
        'Обучение можно перезапустить в меню.',
      info: true,
      next: 'В игру'
    }
  ];

  const step = () => STEPS[idx] || null;

  function isDone() { return !!(SF.settings && SF.settings.get(STORE_KEY)); }
  function markDone() { if (SF.settings) SF.settings.set(STORE_KEY, true); }

  /* ---------------- отрисовка ---------------- */

  function ensureLayer() {
    if (layer) return;
    layer = document.createElement('div');
    layer.className = 'tut-layer';
    layer.innerHTML = '<div class="tut-spot"></div><div class="tut-card"></div>';
    document.body.appendChild(layer);
    spot = layer.querySelector('.tut-spot');
    card = layer.querySelector('.tut-card');
  }

  function renderCard(st) {
    const s = step();
    if (!s || !card) return;
    const dyn = s.dynamic && st ? s.dynamic(st) : null;
    const text = (dyn && dyn.text) || s.text;
    curAnchor = (dyn && dyn.anchor) || s.anchor || '';
    const total = STEPS.length - 2;
    const num = Math.min(Math.max(idx, 1), total);
    card.innerHTML =
      '<div class="tut-k">' + (s.info ? 'ОБУЧЕНИЕ' : 'ШАГ ' + num + ' ИЗ ' + total) + '</div>' +
      '<h4>' + s.title + '</h4>' +
      '<p>' + text.replace(/\n/g, '<br>') + '</p>' +
      (s.docked ? '<div class="tut-where">👉 ' + s.docked + '</div>' : '') +
      '<div class="tut-dots">' + STEPS.map((_, i) =>
        '<i class="' + (i === idx ? 'on' : i < idx ? 'past' : '') + '"></i>').join('') + '</div>' +
      '<div class="tut-actions">' +
      '<button class="tut-skip" data-tut="skip">Пропустить</button>' +
      (s.info ? '<button class="tut-next" data-tut="next">' + (s.next || 'Дальше') + '</button>' : '') +
      '</div>';
    card.querySelectorAll('[data-tut]').forEach((b) => {
      b.onclick = () => {
        if (SF.game && SF.game.audio) SF.game.audio.click();
        if (b.getAttribute('data-tut') === 'skip') stop(true);
        else advance();
      };
    });
    curSig = text + '|' + curAnchor;
    placedKey = '';
  }

  function place() {
    const s = step();
    if (!s || !card) return;
    const el = curAnchor ? document.querySelector(curAnchor) : null;
    const rect = el ? el.getBoundingClientRect() : null;
    const visible = rect && rect.width > 8 && rect.height > 8 &&
      rect.bottom > 0 && rect.top < root.innerHeight;
    const key = (visible ? curAnchor : 'dock') + ':' + (visible
      ? [rect.top, rect.left, rect.width, rect.height].map(Math.round).join(',') : '');
    if (key === placedKey) return;
    placedKey = key;

    const W = root.innerWidth;
    const H = root.innerHeight;
    if (!visible) {
      layer.classList.add('docked');
      spot.style.display = 'none';
      card.style.left = '';
      card.style.top = '';
      return;
    }

    layer.classList.remove('docked');
    spot.style.display = 'block';
    spot.style.left = (rect.left - 8) + 'px';
    spot.style.top = (rect.top - 8) + 'px';
    spot.style.width = (rect.width + 16) + 'px';
    spot.style.height = (rect.height + 16) + 'px';

    const cw = Math.min(320, W - 24);
    const ch = card.offsetHeight || 200;
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - cw / 2), W - cw - 12);
    let top = rect.bottom + 16;
    if (top + ch > H - 12) top = Math.max(12, rect.top - ch - 16);
    card.style.left = left + 'px';
    card.style.top = top + 'px';
  }

  /* ---------------- логика ---------------- */

  function advance() {
    idx++;
    if (idx >= STEPS.length) { stop(false); return; }
    const st = SF.game && SF.game.state;
    if (st) base = snapshot(st);
    renderCard(st);
    place();
    if (SF.game && SF.game.audio) SF.game.audio.click();
  }

  function stop(skipped) {
    if (!active) return;
    active = false;
    idx = -1;
    clearInterval(timer);
    timer = 0;
    placedKey = '';
    curSig = '';
    curAnchor = '';
    if (layer) { layer.remove(); layer = null; spot = null; card = null; }
    markDone();
    const st = SF.game && SF.game.state;
    if (!skipped && st && st.galaxy) st.galaxy.crystals = (st.galaxy.crystals || 0) + 2;
    if (SF.ui && SF.ui.toast) {
      SF.ui.toast(skipped ? 'Обучение пропущено — вернуться можно из меню'
        : '🎓 Обучение пройдено, +2 💎', 'ok');
    }
    if (SF.state && st) SF.state.save(st);
  }

  function start(force) {
    const st = SF.game && SF.game.state;
    if (!st || st.screen !== 'mission') return false;
    if (!force && isDone()) return false;
    if (active) stop(true);
    active = true;
    idx = 0;
    base = snapshot(st);
    ensureLayer();
    renderCard(st);
    place();
    clearInterval(timer);
    timer = setInterval(tick, 350);
    return true;
  }

  function tick() {
    if (!active) return;
    const st = SF.game && SF.game.state;
    if (!st || st.screen !== 'mission') { stop(true); return; }
    const s = step();
    if (!s) { stop(false); return; }
    if (s.dynamic) {
      const d = s.dynamic(st);
      if (d.text + '|' + d.anchor !== curSig) renderCard(st);
    }
    place();
    if (s.done && s.done(st, SF.game)) advance();
  }

  /** Первая миссия: включаем обучение, если планета близка к пригодной. */
  function maybeStart(st) {
    if (active || isDone()) return false;
    if (!st || st.screen !== 'mission') return false;
    const c = SF.state.canColonize(st);
    const close = st.planet.atmo >= 2 && c.tempOk && c.radOk;
    if (!close) return false;
    return start(false);
  }

  function restart() {
    if (SF.settings) SF.settings.set(STORE_KEY, false);
    return start(true);
  }

  SF.tutorial = {
    STEPS,
    start, stop, tick, maybeStart, restart,
    isActive: () => active,
    isDone,
    step: () => (idx >= 0 ? STEPS[idx].id : null)
  };
})(window);
