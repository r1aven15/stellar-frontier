/* ============================================================
   Stellar Frontier: Exodus — контракты галактики
   Долгие цели поверх отдельных партий: считаются по журналу экспедиции,
   дают кристаллы и постоянную прибавку к стартовым ресурсам.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF;

  const DEFS = [
    { id: 'pioneer', icon: '🚩', name: 'Первопроходец', need: 3, crystals: 3, bonus: 0.03,
      desc: 'Закрыть хотя бы одну цель на 3 разных планетах' },
    { id: 'colonist', icon: '🏗', name: 'Колонист', need: 6, crystals: 4, bonus: 0.05,
      desc: 'Закрыть 6 целей суммарно по галактике' },
    { id: 'master', icon: '🌟', name: 'Мастер экспансии', need: 2, crystals: 6, bonus: 0.07,
      desc: 'Полностью зачистить 2 планеты' }
  ];

  function ensure(galaxy) {
    if (!galaxy) return [];
    if (!Array.isArray(galaxy.contracts)) galaxy.contracts = [];
    DEFS.forEach((d) => {
      if (!galaxy.contracts.some((c) => c.id === d.id)) galaxy.contracts.push({ id: d.id, done: false });
    });
    return galaxy.contracts;
  }

  /** Текущий прогресс контракта — всё считается по журналу, без счётчиков. */
  function value(galaxy, id) {
    const j = (galaxy && galaxy.journal) || {};
    const ids = Object.keys(j);
    if (id === 'pioneer') return ids.filter((k) => (j[k].goals || 0) > 0).length;
    if (id === 'colonist') return ids.reduce((s, k) => s + (j[k].goals || 0), 0);
    if (id === 'master') return ids.filter((k) => j[k].cleared).length;
    return 0;
  }

  function list(galaxy) {
    ensure(galaxy);
    return DEFS.map((d) => {
      const rec = galaxy.contracts.find((x) => x.id === d.id) || {};
      const have = Math.min(d.need, value(galaxy, d.id));
      return Object.assign({}, d, {
        have, pct: have / d.need, done: !!rec.done, doneAt: rec.doneAt || 0
      });
    });
  }

  /** Проверить и выдать награды. @returns {Array} закрытые в этот раз контракты */
  function check(galaxy) {
    if (!galaxy) return [];
    ensure(galaxy);
    const won = [];
    list(galaxy).forEach((c) => {
      if (c.done || c.have < c.need) return;
      const rec = galaxy.contracts.find((x) => x.id === c.id);
      rec.done = true;
      rec.doneAt = Date.now();
      galaxy.crystals = (galaxy.crystals || 0) + c.crystals;
      galaxy.contractBonus = Math.min(0.2, (galaxy.contractBonus || 0) + c.bonus);
      won.push(c);
    });
    if (won.length && SF.ui && SF.ui.toast) {
      won.forEach((c) => SF.ui.toast(c.icon + ' Контракт выполнен: ' + c.name + ' · +' + c.crystals + ' 💎', 'ok'));
    }
    return won;
  }

  /** Постоянная прибавка к стартовым ресурсам от закрытых контрактов. */
  function bonus(galaxy) {
    return (galaxy && galaxy.contractBonus) || 0;
  }

  SF.contracts = { DEFS, ensure, list, check, bonus, value };
})(window);
