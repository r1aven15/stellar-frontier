/* ============================================================
   Stellar Frontier: Exodus — цели партии
   Три цели на планету. Дают направление новичку и повод вернуться
   на уже освоенную планету. Прогресс считается из состояния,
   награда выдаётся один раз.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  const POOL = [
    {
      id: 'colony', icon: '🏠', name: 'Основать колонию',
      desc: 'Найти пригодную площадку и поставить купол',
      reward: { crystals: 2 },
      have: (st) => (st.colony ? 1 : 0), need: () => 1
    },
    {
      id: 'pump', icon: '💧', name: 'Водокачка',
      desc: 'Обеспечить колонию водой',
      reward: { metal: 20 },
      have: (st) => ((st.colony && st.colony.buildings.pump) || 0), need: () => 1
    },
    {
      id: 'farms', icon: '🌾', name: 'Две фермы',
      desc: 'Еда — топливо населения',
      reward: { bio: 25 },
      have: (st) => ((st.colony && st.colony.buildings.farm) || 0), need: () => 2
    },
    {
      id: 'mine', icon: '⛏', name: 'Шахта',
      desc: 'Добывать металл из жилы',
      reward: { metal: 25 },
      have: (st) => ((st.colony && st.colony.buildings.mine) || 0), need: () => 1
    },
    {
      id: 'scout', icon: '🔭', name: 'Разведать 5 залежей',
      desc: 'Разведчик вскрывает запасы жил',
      reward: { sci: 12 },
      have: (st) => (st.tiles || []).filter((t) => t.dep && t.seen).length, need: () => 5
    },
    {
      id: 'pop', icon: '👥', name: 'Население 4',
      desc: 'Купола и жилые блоки растят колонию',
      reward: { bio: 20 },
      have: (st) => (st.colony ? st.colony.pop || 0 : 0), need: () => 4
    },
    {
      id: 'era', icon: '🕰', name: 'Эпоха «Индустрия»',
      desc: 'Открывается очками развития',
      reward: { crystals: 3 },
      have: (st) => st.era || 0, need: () => 1
    },
    {
      id: 'water', icon: '💧', name: 'Запас воды 30',
      desc: 'Водокачки и лёд поднимают предел',
      reward: { metal: 15 },
      have: (st) => Math.floor(st.water || 0), need: () => 30
    }
  ];

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Math.abs(h);
  }

  /** Три цели: колония всегда первая, две другие — детерминированно от планеты. */
  function init(state) {
    const rest = POOL.filter((g) => g.id !== 'colony');
    const seed = hash(String(state.planetId || 'kepler') + ':' + (state.planet && state.planet.name));
    const a = rest[seed % rest.length];
    const b = rest[(seed + 3) % rest.length];
    const ids = ['colony', a.id, b.id === a.id ? rest[(seed + 5) % rest.length].id : b.id];
    return ids.map((id) => ({ id, done: false }));
  }

  function ensure(state) {
    if (!state.goals || !state.goals.length) state.goals = init(state);
    return state.goals;
  }

  const byId = (id) => POOL.find((g) => g.id === id);

  function progress(state, goal) {
    const def = byId(goal.id);
    if (!def) return { have: 0, need: 1, pct: 0, name: '?', icon: '•', desc: '', reward: {} };
    const have = def.have(state);
    const need = def.need(state);
    return {
      have: Math.min(have, need), need, pct: Math.min(1, need ? have / need : 1),
      name: def.name, icon: def.icon, desc: def.desc, reward: def.reward
    };
  }

  function rewardText(r) {
    const parts = [];
    if (r.metal) parts.push(r.metal + ' ⛓');
    if (r.bio) parts.push(r.bio + ' 🌿');
    if (r.sci) parts.push(r.sci + ' 🔬');
    if (r.crystals) parts.push(r.crystals + ' 💎');
    return parts.join(' ');
  }

  /** Проверить цели; вернуть список только что закрытых. */
  function check(state) {
    if (!state) return [];
    const list = ensure(state);
    const done = [];
    list.forEach((g) => {
      if (g.done) return;
      const p = progress(state, g);
      if (p.pct < 1) return;
      g.done = true;
      const def = byId(g.id);
      const r = def.reward || {};
      ['metal', 'bio', 'sci'].forEach((k) => { if (r[k]) state.res[k] = (state.res[k] || 0) + r[k]; });
      if (r.crystals && state.galaxy) state.galaxy.crystals = (state.galaxy.crystals || 0) + r.crystals;
      if (SF.state && SF.state.log) SF.state.log(state, '🎯 Цель выполнена: ' + def.name + ' — ' + rewardText(r));
      done.push(def);
    });
    if (SF.campaign) SF.campaign.record(state);
    if (done.length) {
      if (SF.ui && SF.ui.toast) {
        SF.ui.toast('🎯 Цель: ' + done.map((d) => d.name).join(', '), 'ok');
      }
      if (SF.juice) { SF.juice.flash('#59e0ff', 0.16); SF.juice.vibrate(40); }
      if (SF.game && SF.game.audio && SF.game.audio.upgrade) SF.game.audio.upgrade();
    }
    return done;
  }

  const count = (state) => (ensure(state).filter((g) => g.done).length);

  SF.goals = { POOL, init, ensure, progress, check, count, rewardText, byId };
})(window);
