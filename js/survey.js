/**
 * Разведка планеты: что на ней есть, чем это полезно и где садиться.
 *
 * Отчёт детерминирован от id планеты (одинаковый в рамках партии и между
 * перезапусками), а профиль ресурсов — единственный источник правды для
 * генерации карты и добычи: обещанное в отчёте совпадает с тем, что на гексах.
 */
(function (window) {
  'use strict';

  const SF = window.SF;

  const COST = { crystals: 2 };
  const LEVELS = ['нет', 'следы', 'умеренно', 'богато', 'очень богато'];
  const LEVEL_ICON = ['⛔', '·', '▪', '▪▪', '▪▪▪'];

  function hashStr(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function rngFrom(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const lvl = (v) => Math.max(0, Math.min(4, Math.round(v)));

  /**
   * Множители добычи планеты. metal/bio 1..8 → 0.66..1.43,
   * редкие элементы дают жилы, радиация — аномалии (наука).
   */
  function profile(def) {
    const r = (def && def.res) || {};
    const metal = r.metal === undefined ? 4 : r.metal;
    const bio = r.bio === undefined ? 4 : r.bio;
    const rare = r.rare === undefined ? 2 : r.rare;
    return {
      metal: +(0.6 + metal * 0.1).toFixed(2),
      bio: +(0.6 + bio * 0.1).toFixed(2),
      sci: +(0.85 + ((def && def.rad) || 0) / 300).toFixed(2),
      rare
    };
  }

  /** Веса типов гексов с поправкой на ресурсы планеты. */
  function tileWeights(def) {
    const w = Object.assign({}, def.weights || {});
    const r = def.res || {};
    const metal = r.metal === undefined ? 4 : r.metal;
    const bio = r.bio === undefined ? 4 : r.bio;
    const rare = r.rare === undefined ? 2 : r.rare;
    w.vein = Math.max(0, (w.vein || 0) * (0.45 + rare * 0.17));
    w.biome = Math.max(0, (w.biome || 0) * (0.3 + bio * 0.17));
    w.rock = Math.max(0, (w.rock || 0) * (0.6 + metal * 0.1));
    w.crater = Math.max(0, (w.crater || 0) * (0.7 + metal * 0.08));
    return w;
  }

  /** Полный отчёт разведки. */
  function build(def) {
    if (!def) return null;
    const rnd = rngFrom(hashStr('sf-survey-1:' + def.id));
    const j = (a, b) => a + rnd() * (b - a);
    const atmo = def.atmo || 0;
    const water = !!def.water;
    const res = def.res || {};
    const metal = res.metal || 0;
    const bio = res.bio || 0;
    const rare = res.rare || 0;
    const rad = def.rad || 0;
    const temp = def.temp || 0;
    const grav = def.grav || 1;

    // --- атмосфера ---
    const press = [0, j(0.15, 0.45), j(0.6, 0.9), j(0.95, 1.05), j(1.9, 2.4)][atmo] || 0;
    const o2 = atmo >= 3 ? j(17, 24) : atmo === 2 ? j(1, 4) : 0;
    const co2 = atmo === 0 ? 0 : atmo >= 3 ? j(0.5, 3) : j(28, 70);
    const n2 = atmo === 0 ? 0 : Math.max(0, 100 - o2 - co2 - j(0.6, 2.4));
    const breathable = atmo >= 3 && o2 > 15 && rad < 45 && temp >= 250 && temp <= 312;
    const atmoText = atmo === 0 ? 'вакуум' : breathable ? 'пригодна для дыхания'
      : atmo >= 3 ? 'пригодна, но нужна защита' : atmo === 2 ? 'разрежённая, нужен купол'
      : 'токсичная, только купол';

    // --- флора ---
    const flora = [];
    if (bio >= 6 && water) flora.push('папоротники', 'цветковые', 'мхи');
    else if (bio >= 4 && water) flora.push('мхи', 'кустарники', 'водоросли');
    else if (bio >= 4) flora.push('лишайники', 'кустарники');
    else if (bio >= 2) flora.push('лишайники', 'криптофлора');
    if (temp > 300 && flora.length) flora.push('жаростойкие суккуленты');
    if (temp < 252) flora.push('криптобионты во льду');
    if (!flora.length) flora.push('высшей флоры нет');
    const edible = bio >= 5;
    const floraNote = edible
      ? 'Съедобная биомасса: фермы и гидропоника дают больше 🌿'
      : bio >= 3 ? 'Биомасса скудная: еду придётся возить или растить в куполах'
      : 'Живого почти нет: биомассу только завозить';

    // --- фауна ---
    const faunaPresent = bio >= 4 && water;
    const danger = faunaPresent ? (rad > 45 ? 3 : bio >= 6 ? 2 : 1) : 0;
    const faunaNote = !faunaPresent ? 'Крупной фауны не обнаружено'
      : danger >= 3 ? 'Хищники с высокой активностью — охраняйте колонию'
      : danger === 2 ? 'Крупные животные: держите штурмовика рядом'
      : 'Фауна пугливая, угрозы почти нет';

    // --- ресурсы ---
    // Уровень = тот же множитель, что и в экономике: отчёт не врёт.
    const P = profile(def);
    const lvlMult = (m) => Math.max(0, Math.min(4, Math.round((m - 0.6) / 0.2)));
    const resLvl = {
      metal: lvlMult(P.metal),
      bio: lvlMult(P.bio + (water ? 0.1 : 0) - (temp > 305 ? 0.2 : 0)),
      crystals: rare <= 1 ? 0 : lvl(rare * 0.6),
      sci: lvl(rad / 20)
    };

    // --- опасности ---
    const hazards = [];
    if (!atmo) hazards.push({ icon: '☢', text: 'Вакуум и жёсткая радиация — купол обязателен' });
    else if (atmo <= 1) hazards.push({ icon: '☣', text: 'Токсичная атмосфера — фильтры и очистка' });
    if (rad > 50) hazards.push({ icon: '☢', text: 'Радиация ' + rad + ' — щит купола не роскошь' });
    if (temp > 300) hazards.push({ icon: '🔥', text: 'Жара ' + temp + 'K — охлаждение гексов' });
    if (temp < 255) hazards.push({ icon: '❄', text: 'Мороз ' + temp + 'K — обогрев гексов' });
    if (grav > 1.5) hazards.push({ icon: '⚖', text: 'Гравитация ' + grav.toFixed(1) + 'g — юниты медленнее' });
    if (water && atmo >= 2) hazards.push({ icon: '🌪', text: 'Штормы над океаном' });

    // --- где садиться ---
    let trait = 'plain';
    if (metal >= 6 && bio <= 4) trait = 'hill';
    else if (water && bio >= 5) trait = 'coast';
    else if (rad >= 60) trait = 'polar';
    const T = (SF.SITE_TRAITS && SF.SITE_TRAITS[trait]) || { name: 'Равнина', icon: '🌿' };
    const verdict = {
      trait,
      name: T.name,
      icon: T.icon,
      text: trait === 'coast' ? 'Садитесь у воды: биомасса и рост колонии'
        : trait === 'hill' ? 'Садитесь в предгорьях: металл под ногами'
        : trait === 'polar' ? 'Полярный край: наука и аномалии'
        : 'Обычная равнина: ровный старт без перекосов'
    };

    // Что планета сама подсказывает: специализация колонии.
    const spec = bio >= 6 ? 'agro' : metal >= 6 ? 'industry'
      : rad >= 45 ? 'science' : (bio >= metal ? 'agro' : 'industry');
    verdict.spec = spec;

    // --- оценка пригодности ---
    const score = Math.max(0, Math.min(100, Math.round(
      28 + atmo * 9 + (water ? 8 : 0) + bio * 3.2 + metal * 2.2 +
      (breathable ? 10 : 0) - rad * 0.35 - Math.abs(temp - 288) * 0.5
    )));

    return {
      id: def.id, name: def.name, icon: def.icon, tag: def.tag,
      score,
      atmo: { press: +press.toFixed(2), o2: Math.round(o2), co2: Math.round(co2),
        n2: Math.round(n2), breathable, text: atmoText },
      climate: { temp, water, grav },
      flora: { kinds: flora.slice(0, 3), edible, note: floraNote },
      fauna: { present: faunaPresent, danger, note: faunaNote },
      res: resLvl,
      hazards,
      verdict,
      profile: P
    };
  }

  /* ---------------- покупка разведки ---------------- */

  function galaxyOf(g) {
    return g || (SF.game && SF.game.state && SF.game.state.galaxy) || null;
  }

  function isScanned(g, id) {
    const G = galaxyOf(g);
    return !!(G && G.scans && G.scans[id]);
  }

  /** Отчёт, если планета уже изучена, иначе null. */
  function get(g, id) {
    if (!isScanned(g, id)) return null;
    const def = (SF.PLANETS || []).find((p) => p.id === id);
    return def ? build(def) : null;
  }

  function canAfford(g) {
    const G = galaxyOf(g);
    return !!(G && (G.crystals || 0) >= COST.crystals);
  }

  /**
   * Купить разведку. Возвращает {ok, report, message}.
   * Кристаллы списываются только при успехе.
   */
  function scan(g, id) {
    const G = galaxyOf(g);
    const def = (SF.PLANETS || []).find((p) => p.id === id);
    if (!G || !def) return { ok: false, message: 'Нет данных о планете' };
    if (!G.scans) G.scans = {};
    if (G.scans[id]) return { ok: true, report: build(def), message: 'Планета уже изучена' };
    if ((G.crystals || 0) < COST.crystals) {
      return { ok: false, message: 'Нужно ' + COST.crystals + ' 💎 на зонд' };
    }
    G.crystals -= COST.crystals;
    G.scans[id] = { turn: 0, score: build(def).score };
    if (SF.state && SF.state.save && SF.game.state) SF.state.save(SF.game.state);
    return { ok: true, report: build(def), message: '🔍 Разведка доставлена' };
  }

  SF.survey = {
    COST, LEVELS, LEVEL_ICON,
    profile, tileWeights, build, get, isScanned, canAfford, scan
  };
})(window);
