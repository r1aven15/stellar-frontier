/* ============================================================
   Stellar Frontier: Exodus — Галактический совет
   Над колониями стоит Совет: он даёт задания с дедлайном, платит
   кристаллами и репутацией, а за провалы и агрессию вводит санкции
   и присылает флот. Репутация живёт в galaxy.council, поэтому
   переезжает с планеты на планету вместе с кораблём.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  const C = () => SF.COUNCIL || {};
  const BUILDINGS = ['farm', 'mine', 'lab', 'pump'];

  function ensure(galaxy) {
    if (!galaxy) return null;
    if (!galaxy.council) {
      galaxy.council = {
        rep: C().startRep || 50,
        task: null,
        lastTurn: 0,
        sanctions: 0,
        done: 0,
        failed: 0,
        history: []
      };
    }
    return galaxy.council;
  }

  function rep(galaxy) {
    const c = ensure(galaxy);
    return c ? c.rep : 0;
  }

  function rankLabel(v) {
    if (v >= C().allyRep) return 'Патрон';
    if (v >= 55) return 'Союзник';
    if (v >= 35) return 'Наблюдатель';
    if (v >= C().hostileRep) return 'Под надзором';
    return 'Вне закона';
  }

  function priceMul(state) {
    const c = ensure(state && state.galaxy);
    return c && c.sanctions > 0 ? C().sanctionPrice || 1 : 1;
  }

  function pick(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  function buildingName(id) {
    const B = (SF.BUILDINGS && SF.BUILDINGS[id]) || {};
    return B.name || id;
  }

  /** Задание совета: поставка, стройка, зачистка планеты или цели партии. */
  function makeTask(state) {
    const c = ensure(state.galaxy);
    const turn = state.turn || 1;
    const kinds = [
      () => ({ kind: 'deliver', res: 'metal', need: 40 + Math.round(turn * 1.5), icon: '⛓' }),
      () => ({ kind: 'deliver', res: 'bio', need: 30 + turn, icon: '🌿' }),
      () => ({ kind: 'deliver', res: 'sci', need: 18 + Math.round(turn / 2), icon: '🔬' })
    ];
    // Стройка и цели имеют смысл только когда есть колония и незакрытые цели.
    if (state.colony) {
      kinds.push(() => {
        const b = pick(BUILDINGS);
        return { kind: 'build', building: b, need: 2, icon: '🏗',
          base: (state.colony && state.colony.buildings[b]) || 0 };
      });
    }
    const alive = (state.factions || []).filter((f) => !f.defeated).length;
    if (alive > 0) kinds.push(() => ({ kind: 'clear', need: alive, icon: '⚔' }));
    if (SF.goals && SF.goals.count(state) < 3) {
      kinds.push(() => ({ kind: 'goals', need: 2, icon: '🎯', base: SF.goals.count(state) }));
    }
    const t = pick(kinds)();
    t.turn = turn;
    t.deadline = turn + (C().deadline || 10);
    t.done = false;
    t.text = taskText(t);
    c.task = t;
    c.lastTurn = turn;
    return t;
  }

  function taskText(t) {
    if (t.kind === 'deliver') return 'Поставка на склад Совета: ' + t.need + ' ' + t.icon;
    if (t.kind === 'build') return 'Построить ' + t.need + ' × ' + buildingName(t.building);
    if (t.kind === 'clear') return 'Зачистить планету от соперников';
    if (t.kind === 'goals') return 'Закрыть ' + t.need + ' цели партии';
    return 'Задание';
  }

  /** Сколько уже сделано по заданию (для поставки — сколько лежит на складе). */
  function progress(state, t) {
    if (!t) return 0;
    if (t.kind === 'deliver') return Math.min(state.res[t.res] || 0, t.need);
    if (t.kind === 'build') {
      const have = (state.colony && state.colony.buildings[t.building]) || 0;
      return Math.max(0, have - (t.base || 0));
    }
    if (t.kind === 'clear') return (state.factions || []).filter((f) => f.defeated).length;
    if (t.kind === 'goals') return Math.max(0, (SF.goals ? SF.goals.count(state) : 0) - (t.base || 0));
    return 0;
  }

  function complete(state, t) {
    const g = state.galaxy;
    const c = ensure(g);
    if (!c || !t) return null;
    if (t.kind === 'deliver') {
      if ((state.res[t.res] || 0) < t.need) return { ok: false, message: 'На складе не хватает ' + t.icon };
      state.res[t.res] -= t.need;
    }
    const R = C().rewardGems || [6, 14];
    const gems = R[0] + Math.floor(Math.random() * (R[1] - R[0] + 1));
    g.crystals = (g.crystals || 0) + gems;
    c.rep = Math.min(100, c.rep + (C().rewardRep || 8));
    c.done += 1;
    c.history.unshift({ turn: state.turn, ok: true, text: t.text });
    c.history = c.history.slice(0, 8);
    c.task = null;
    if (SF.state && SF.state.log) SF.state.log(state, '🏛 Совет доволен: +' + gems + ' 💎, репутация ' + c.rep);
    return { ok: true, message: '🏛 Совет доволен: +' + gems + ' 💎', gems };
  }

  function fail(state, t) {
    const c = ensure(state.galaxy);
    if (!c || !t) return null;
    c.rep = Math.max(0, c.rep - (C().failRep || 10));
    c.sanctions = C().sanctionTurns || 8;
    c.failed += 1;
    c.history.unshift({ turn: state.turn, ok: false, text: t.text });
    c.history = c.history.slice(0, 8);
    c.task = null;
    if (SF.state && SF.state.log) SF.state.log(state, '🏛 Совет ввёл санкции: обмен дороже ' + c.sanctions + ' ходов');
    return { ok: false, message: '🏛 Провал задания: санкции на ' + c.sanctions + ' ходов' };
  }

  /** Совет реагирует на удар по нейтралу или по своему члену. */
  function onAttack(state, faction, wasNeutral) {
    const c = ensure(state && state.galaxy);
    if (!c) return 0;
    let delta = 0;
    if (wasNeutral) delta += C().attackNeutralRep || 6;
    if (faction && faction.council) delta += C().attackCouncilRep || 14;
    if (!delta) return 0;
    c.rep = Math.max(0, c.rep - delta);
    if (SF.state && SF.state.log) SF.state.log(state, '🏛 Совет осудил агрессию: репутация −' + delta + ' (теперь ' + c.rep + ')');
    return delta;
  }

  /** Ход совета: дедлайны, авто-выполнение, флот, патронаж. */
  function onTurn(state) {
    const g = state && state.galaxy;
    if (!g) return null;
    const c = ensure(g);
    const out = [];
    if (c.sanctions > 0) c.sanctions -= 1;

    if (c.task) {
      if (c.task.kind !== 'deliver' && progress(state, c.task) >= c.task.need) {
        const r = complete(state, c.task);
        if (r) out.push(r.message);
      } else if ((state.turn || 1) > c.task.deadline) {
        const r = fail(state, c.task);
        if (r) out.push(r.message);
      }
    }

    if (!c.task && (state.turn || 1) - (c.lastTurn || 0) >= (C().taskEvery || 6)) {
      const t = makeTask(state);
      out.push('🏛 Новое задание Совета: ' + t.text + ' (до хода ' + t.deadline + ')');
    }

    // Флот совета приходит к тем, кто совсем потерял доверие.
    if (c.rep < (C().hostileRep || 22) && state.colony && !state.admin
        && (state.turn || 1) > 15 && (state.turn || 1) % (C().fleetEvery || 6) === 0) {
      const dmg = 10 + Math.round((C().hostileRep || 22) - c.rep);
      state.colonyHp = Math.max(0, (state.colonyHp || 100) - dmg);
      if (SF.state && SF.state.log) SF.state.log(state, '🚨 Флот Совета: −' + dmg + ' прочности колонии');
      out.push('🚨 Флот Совета бьёт по колонии: −' + dmg);
      if (state.colonyHp <= 0 && state.colony) {
        state.colony = null;
        state.colonyHp = 100;
      }
    }

    // Патронаж: совет платит кристаллами за лояльность.
    if (c.rep >= (C().allyRep || 75) && (state.turn || 1) % 2 === 0) {
      g.crystals = (g.crystals || 0) + 1;
    }
    return out;
  }

  /** Отправить поставку по заданию (кнопка в модалке совета). */
  function deliver(state) {
    const c = ensure(state.galaxy);
    if (!c || !c.task || c.task.kind !== 'deliver') return { ok: false, message: 'Сейчас нет поставки' };
    return complete(state, c.task);
  }

  SF.council = { ensure, rep, rankLabel, priceMul, makeTask, taskText, progress, onTurn, onAttack, deliver, complete, fail };
})(window);
