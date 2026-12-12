/* ============================================================
   Stellar Frontier: Exodus — журнал экспедиции
   Помнит по каждой планете: сколько целей закрыто, зачищена ли она,
   сколько боевых юнитов демобилизовано. Каждая закрытая цель даёт
   +1% к стартовым ресурсам следующей миссии (максимум +20%) —
   прогресс галактики, а не одной партии.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  const MAX_BONUS = 0.2;
  const PER_GOAL = 0.01;

  function ensure(galaxy) {
    if (!galaxy) return {};
    if (!galaxy.journal || typeof galaxy.journal !== 'object') galaxy.journal = {};
    return galaxy.journal;
  }

  function entry(galaxy, id) {
    const j = ensure(galaxy);
    if (!j[id]) j[id] = { name: id, goals: 0, cleared: false, retired: 0, turns: 0 };
    return j[id];
  }

  /** Записать текущее состояние планеты. Идемпотентно: значения только растут. */
  function record(state) {
    if (!state || !state.galaxy || !state.planetId) return null;
    const e = entry(state.galaxy, state.planetId);
    const goals = SF.goals ? SF.goals.count(state) : 0;
    e.name = (state.planet && state.planet.name) || e.name;
    e.goals = Math.max(e.goals || 0, goals);
    e.cleared = !!(e.cleared || (SF.state.planetCleared && SF.state.planetCleared(state)));
    e.turns = Math.max(e.turns || 0, state.turn || 1);
    // Контракты считаются по журналу: проверяем сразу после записи.
    if (SF.contracts) SF.contracts.check(state.galaxy);
    return e;
  }

  function noteRetire(state) {
    const e = record(state);
    if (e) e.retired = (e.retired || 0) + 1;
  }

  function totals(galaxy) {
    const j = ensure(galaxy);
    const out = { planets: 0, goals: 0, cleared: 0, retired: 0 };
    Object.keys(j).forEach((id) => {
      const e = j[id];
      if (!e) return;
      out.planets += 1;
      out.goals += e.goals || 0;
      if (e.cleared) out.cleared += 1;
      out.retired += e.retired || 0;
    });
    return out;
  }

  /** Множитель стартовых ресурсов следующей миссии. */
  function bonus(galaxy) {
    const contract = SF.contracts ? SF.contracts.bonus(galaxy) : 0;
    return 1 + Math.min(MAX_BONUS, PER_GOAL * totals(galaxy).goals) + contract;
  }

  function applyBonus(state, galaxy) {
    const mul = bonus(galaxy);
    state.campaignMult = mul;
    if (mul <= 1) return mul;
    ['metal', 'bio', 'sci'].forEach((r) => {
      if (state.res[r]) state.res[r] = Math.round(state.res[r] * mul);
    });
    return mul;
  }

  SF.campaign = { MAX_BONUS, PER_GOAL, ensure, entry, record, noteRetire, totals, bonus, applyBonus };
})(window);
