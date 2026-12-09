/**
 * Биржа: обмен ресурсов внутри колонии.
 *
 * Курс зависит от планеты: чего на ней много — то дёшево. На Проксиме
 * металл уходит за бесценок, на Кеплере за него дают втрое больше биомассы.
 * Это делает торговлю между планетами осмысленной.
 */
(function (window) {
  'use strict';

  const SF = window.SF;

  const ICON = { metal: '⛓', bio: '🌿', sci: '🔬', water: '💧' };
  const NAME = { metal: 'металл', bio: 'биомасса', sci: 'наука', water: 'вода' };
  const SPREAD = 0.8;   // наценка биржи

  /** Ценность единицы ресурса на этой планете (чем больше — тем дороже). */
  function valueOf(state, res) {
    if (res === 'water') return 1.0;
    const P = state.profile || { metal: 1, bio: 1, sci: 1 };
    const m = P[res] || 1;
    return 1 / m;   // избыток → дешевле
  }

  /** Сколько единиц to дадут за amount единиц from. */
  function rate(state, from, to, amount) {
    const a = amount || 10;
    const v = valueOf(state, from) / valueOf(state, to);
    return Math.max(1, Math.round(a * v * SPREAD));
  }

  function have(state, res) {
    return res === 'water' ? Math.floor(state.water || 0) : Math.floor(state.res[res] || 0);
  }

  function give(state, res, n) {
    if (res === 'water') {
      state.water = Math.max(0, (state.water || 0) + n);
      state.water = Math.min(SF.state.waterCap(state), state.water);
    } else {
      state.res[res] = Math.max(0, (state.res[res] || 0) + n);
    }
  }

  function exchange(state, from, to, amount) {
    const a = amount || 10;
    if (!ICON[from] || !ICON[to] || from === to) return { ok: false, message: 'Такой обмен невозможен' };
    if (have(state, from) < a) return { ok: false, message: 'Не хватает ' + NAME[from] };
    const got = rate(state, from, to, a);
    if (to === 'water' && (state.water || 0) + got > SF.state.waterCap(state)) {
      return { ok: false, message: 'Резервуары полны — вода не влезет' };
    }
    give(state, from, -a);
    give(state, to, got);
    SF.state.log(state, `🛒 Биржа: ${a} ${ICON[from]} → ${got} ${ICON[to]}`);
    return { ok: true, got, message: `🛒 ${a} ${ICON[from]} → ${got} ${ICON[to]}` };
  }

  SF.trade = { ICON, NAME, valueOf, rate, exchange, have };
})(window);
