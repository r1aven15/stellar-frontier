/* ============================================================
   Stellar Frontier: Exodus — конфигурация
   Все числа баланса и статические данные. Без магии в коде игры.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF || (root.SF = {});

  const CONFIG = {
    /* карта */
    COLS: 14,
    ROWS: 12,
    HEX: 1.0,                 // радиус описанной окружности гекса
    UNIT_SCALE: 2.9,          // юниты крупнее, чтобы их не прятали постройки
    GLOBE: true,              // карта — полный глобус (геодезическая сетка)
    GLOBE_SUB: 3,             // уровни сабдивизии: 3 → 642 тайла (2 → 162)
    HEX_GAP: 1.0,             // точная стыковка гексов без швов

    /* камера */
    CAM_DIST: 19,
    CAM_MIN_DIST: 7,
    CAM_MAX_DIST: 40,
    CAM_PITCH_MIN: 26 * Math.PI / 180,
    CAM_PITCH_MAX: 72 * Math.PI / 180,
    CAM_PITCH_START: 40 * Math.PI / 180,
    CAM_LERP: 0.3,
    PAN_SPEED: 1.0,   // множитель к «1:1»: 1 — карта идёт точно за пальцем

    /* корабль */
    SHIP_ENERGY_MAX: 100,
    SHIP_MOVE_COST: 7,
    SHIP_VISION: 3,
    COLONY_VISION: 4,
    SCOUT_VISION: 2,
    UNIT_VISION: 2,

    /* колония */
    COLONY_POP_GOAL: 10,
    COLONY_START_POP: 1,
    COLONY_BASE_FOOD: 3,
    COLONY_FOOD_PER_FARM: 4,
    COLONY_FOOD_PER_POP: 1,
    COLONY_POP_FOOD_COST: 5,

    /* планета */
    TARGET_TEMP: 288,
    TEMP_TOLERANCE: 30,
    RAD_MAX_COLONY: 45,

    /* ИИ */
    AI_COUNT: 2,
    AI_ACTION_DELAY: 820,
    AI_FOCUS_DELAY: 460,
    AI_POP_PER_TURN: 0.15,
    AI_OUTPOST_POP: 5,
    AI_OUTPOST_EVERY: 7,

    /* юниты */
    UNIT_MOVE_TWEEN: 0.42,
    SETTLEMENT_MIN_DIST: 2,
    SETTLEMENT_START_POP: 1,
    SETTLEMENT_BASE_FOOD: 2,
    SETTLEMENT_POP_FOOD_COST: 5,
    SETTLEMENT_MAX_POP: 6,
    AI_START_TURN: 3,
    AI_READY_DELAY: 2,

    SAVE_KEY: 'stellar_frontier_v2_save'
  };

  const ATMOSPHERES = ['Отсутствует', 'Токсичная', 'Разрежённая', 'Пригодная', 'Плотная'];

  /**
   * Типы гексов. h — высота верхней грани, top/side — базовые цвета.
   * walk — можно ли встать кораблём.
   */
  const TILES = {
    ocean:  { name: 'Океан',      icon: '🌊', h: 0.02, top: 0x2a86b8, side: 0x14506e, walk: false, water: true },
    ice:    { name: 'Лёд',        icon: '🧊', h: 0.40, top: 0xd8ecf8, side: 0x9db8c8, walk: true },
    rock:   { name: 'Скалы',      icon: '🪨', h: 0.62, top: 0x8e8a84, side: 0x5f5b56, walk: true },
    desert: { name: 'Пустыня',    icon: '🏜️', h: 0.30, top: 0xdfc08a, side: 0xa88f62, walk: true },
    toxic:  { name: 'Токс. пустошь', icon: '☣️', h: 0.30, top: 0x8fbf3c, side: 0x5c7d22, walk: true, rad: 6 },
    crater: { name: 'Кратер',     icon: '🕳️', h: 0.20, top: 0x6d655c, side: 0x463f39, walk: true },
    vein:   { name: 'Жила',       icon: '💎', h: 0.44, top: 0xa08f6a, side: 0x6d6047, walk: true },
    biome:  { name: 'Биом',       icon: '🌿', h: 0.34, top: 0x6dbf4a, side: 0x3f8232, walk: true }
  };

  /** Действия терраформирования. */
  const ACTIONS = {
    cleanse: { name: 'Очистить',  icon: '🧪', from: ['toxic'], to: 'desert', cost: { energy: 14, metal: 2 }, turns: 2, rad: -9, hint: 'Токсичная пустошь → пустыня. Снижает радиацию.' },
    flood:   { name: 'Затопить',  icon: '💧', from: ['desert', 'crater'], to: 'ocean', cost: { energy: 20 }, turns: 3, water: 1, hint: 'Создаёт водоём. Повышает влажность.' },
    green:   { name: 'Озеленить', icon: '🌱', from: ['desert', 'toxic'], to: 'biome', cost: { energy: 16, bio: 4 }, turns: 2, atmo: 0.4, hint: 'Пустыня → биом. Главный шаг к пригодной атмосфере.' },
    heat:    { name: 'Нагреть',   icon: '🔥', from: '*', to: null, cost: { energy: 11 }, turns: 1, temp: 9, hint: 'Температура планеты +9K.' },
    cool:    { name: 'Охладить',  icon: '❄️', from: '*', to: null, cost: { energy: 11 }, turns: 1, temp: -9, hint: 'Температура планеты −9K.' }
  };

  /** Юниты, которых нанимает колония. */
  const UNITS = {
    worker: {
      name: 'Рабочий', icon: '🔧', cost: { metal: 18, bio: 4 }, moves: 2, era: 0,
      desc: 'Строит фермы, шахты и генераторы на гексах'
    },
    settler: {
      name: 'Колонист', icon: '🏕️', cost: { metal: 28, bio: 12 }, moves: 2, era: 0,
      desc: 'Основывает новое поселение на выбранном гексе'
    },
    trooper: {
      name: 'Штурмовик', icon: '🛡️', cost: { metal: 24, bio: 8 }, moves: 2, era: 0,
      hp: 12, atk: 6,
      desc: 'Боевой мех: атакует корабли и колонии соперников'
    },
    scout: {
      name: 'Разведчик', icon: '🔭', cost: { metal: 16, bio: 6 }, moves: 4, era: 1,
      hp: 8, atk: 3, vision: 3,
      desc: 'Дальний обзор, открывает аномалии на карте'
    },
    engineer: {
      name: 'Инженер', icon: '🛠️', cost: { metal: 26, bio: 10 }, moves: 2, era: 2,
      hp: 10, atk: 2,
      desc: 'Строит улучшения за 1 ход вместо 2'
    },
    mech: {
      name: 'Тяжёлый мех', icon: '🤖', cost: { metal: 46, bio: 16, sci: 6 }, moves: 2, era: 2,
      hp: 24, atk: 12,
      desc: 'Бронированная машина: грызёт колонии соперников'
    },
    drone: {
      name: 'Дрон', icon: '🛸', cost: { metal: 40, bio: 8, sci: 14 }, moves: 4, era: 3,
      hp: 14, atk: 8, fly: true,
      desc: 'Летает над океаном и горами — где пехота не пройдёт'
    },
    medic: {
      name: 'Медик', icon: '⚕️', cost: { metal: 24, bio: 20, sci: 6 }, moves: 2, era: 3,
      hp: 10, atk: 1,
      desc: 'Каждый ход лечит соседние юниты на 4 HP'
    },
    titan: {
      name: 'Титан', icon: '🗿', cost: { metal: 90, bio: 30, sci: 40 }, moves: 2, era: 4,
      hp: 46, atk: 20,
      desc: 'Ходячая крепость эпохи Сингулярности'
    },
    excavator: {
      name: 'Экскаватор', icon: '🚜', cost: { metal: 22, bio: 6 }, moves: 2, era: 1,
      hp: 12, atk: 4, faction: 'helios',
      desc: 'Уникальный юнит «Гелиоса»: +25 ⛓ при постройке шахты'
    },
    savant: {
      name: 'Савант', icon: '🧠', cost: { metal: 18, sci: 12 }, moves: 2, era: 1,
      hp: 8, atk: 2, faction: 'nova',
      desc: 'Уникальный юнит «Новы»: +2 🔬 каждый ход'
    },
    gardener: {
      name: 'Садовник', icon: '🌳', cost: { metal: 14, bio: 18 }, moves: 3, era: 1,
      hp: 8, atk: 1, faction: 'verdant',
      desc: 'Уникальный юнит «Верданта»: озеленяет гекс бесплатно'
    },
    raider: {
      name: 'Рейдер', icon: '🏴', cost: { metal: 20, bio: 6 }, moves: 3, era: 1,
      hp: 16, atk: 9, faction: 'vanguard',
      desc: 'Уникальный юнит «Авангарда»: бьёт и отступает'
    }
  };

  /** Улучшения гексов (строятся рабочими). */
  const IMPROVEMENTS = {
    farm: {
      name: 'Ферма', icon: '🌾', cost: { metal: 6 }, turns: 2, on: ['desert', 'biome', 'toxic'],
      yield: { food: 3 }, desc: '+3 еды каждый ход',
      up: [
        { name: 'Гидропоника', icon: '🌱', cost: { metal: 16, bio: 8 }, turns: 2, yield: { food: 7 }, desc: '+7 еды каждый ход' },
        { name: 'Агрокомплекс', icon: '🏭', cost: { metal: 30, sci: 8 }, turns: 3, yield: { food: 12 }, desc: '+12 еды каждый ход' }
      ]
    },
    mine: {
      name: 'Шахта', icon: '⛏️', cost: { metal: 8 }, turns: 2, on: ['rock', 'vein', 'crater'],
      yield: { metal: 3 }, desc: '+3 металла каждый ход',
      up: [
        { name: 'Буровая', icon: '🛢️', cost: { metal: 18 }, turns: 2, yield: { metal: 7 }, desc: '+7 металла каждый ход' },
        { name: 'Глубинный карьер', icon: '🏗️', cost: { metal: 34, sci: 6 }, turns: 3, yield: { metal: 12 }, desc: '+12 металла каждый ход' }
      ]
    },
    solar: {
      name: 'Генератор', icon: '🔆', cost: { metal: 10 }, turns: 3, on: '*',
      yield: { sci: 1, energy: 2 }, desc: '+1 наука, +2 энергии',
      up: [
        { name: 'Реактор', icon: '⚡', cost: { metal: 20, sci: 6 }, turns: 2, yield: { sci: 2, energy: 5 }, desc: '+2 науки, +5 энергии' },
        { name: 'Сингулярный реактор', icon: '🌀', cost: { metal: 40, sci: 14 }, turns: 3, yield: { sci: 4, energy: 9 }, desc: '+4 науки, +9 энергии' }
      ]
    }
  };

  /** Общая шкала уровней построек. */
  const IMPROVE_MAX_LEVEL = 3;

  const BUILDINGS = {
    farm:   { name: 'Ферма',    icon: '🌾', era: 0, cost: { metal: 18 }, desc: '+4 биомассы/ход, пьёт 1 💧' },
    pump:   { name: 'Водокачка', icon: '🚰', era: 0, cost: { metal: 16 }, desc: '+3 воды/ход, +10 к запасу' },
    mine:   { name: 'Шахта',    icon: '⛏️', era: 0, cost: { metal: 22 }, desc: '+2 металла/ход' },
    lab:    { name: 'Лаборатория', icon: '🔬', era: 0, cost: { metal: 26, bio: 8 }, desc: '+2 науки, −1 радиация/ход' },
    dome:   { name: 'Купол',    icon: '⛺', era: 0, cost: { metal: 30, bio: 6 }, desc: 'Защита от чужой атмосферы' },
    housing: { name: 'Жилой блок', icon: '🏘️', era: 1, cost: { metal: 34, bio: 14 }, desc: '+6 к лимиту населения' },
    turret: { name: 'Турель',   icon: '🔫', era: 1, cost: { metal: 28 }, desc: '+6 защиты колонии' },
    hydro:  { name: 'Гидропоника', icon: '💧', era: 1, cost: { metal: 26, bio: 6 }, desc: '+3 биомассы и +1 к росту, пьёт 2 💧' },
    foundry: { name: 'Литейная', icon: '🏭', era: 2, cost: { metal: 38, bio: 10 }, desc: '+3 металла/ход' },
    reactor: { name: 'Реактор',  icon: '⚛️', era: 2, cost: { metal: 34, sci: 12 }, desc: '+5 энергии кораблю каждый ход' },
    clinic: { name: 'Клиника',   icon: '🏥', era: 2, cost: { metal: 30, bio: 24 }, desc: '+2 к росту населения' },
    radar:  { name: 'Радар',     icon: '📡', era: 3, cost: { metal: 32, sci: 16 }, desc: '+10 защиты, видно дальше' },
    genelab: { name: 'Генлаборатория', icon: '🧬', era: 3, cost: { metal: 44, sci: 26 }, desc: '+3 науки, +4 к лимиту' },
    shieldgen: { name: 'Щит купола', icon: '🛡', era: 3, cost: { metal: 40, sci: 20 }, desc: '+8 прочности колонии каждый ход' },
    aicore: { name: 'ИИ-ядро',   icon: '🌌', era: 4, cost: { metal: 70, bio: 30, sci: 60 }, desc: '+2⛓ +2🌿 +3🔬 каждый ход' },
    spaceport: { name: 'Космодром', icon: '🚀', era: 1, cost: { metal: 100, bio: 50, sci: 30 }, desc: 'Перелёт на другую планету' }
  };

  /** Эпохи развития колонии. Порог — очки развития. */
  /** Специализация колонии: выбор один раз, задаёт перекос экономики. */
  const COLONY_SPECS = {
    industry: { icon: '🏭', name: 'Промышленность', desc: '+25% металла, −10% биомассы', mods: { metal: 0.25, bio: -0.1 } },
    agro:     { icon: '🌾', name: 'Агросектор',     desc: '+25% биомассы, −10% металла', mods: { bio: 0.25, metal: -0.1 } },
    science:  { icon: '🔬', name: 'Научный центр',  desc: '+30% науки, −5% металла',     mods: { sci: 0.3, metal: -0.05 } }
  };

  /** Вода: запас, добыча, расход. */
  const WATER = {
    capBase: 30, capPerPump: 10,
    pumpYield: 3,          // 💧 за водокачку в ход
    farmCost: 1,           // 💧 на ферму в ход
    hydroCost: 2,          // 💧 на гидропонику в ход
    dryMul: 0.5,           // урожай без полива
    greenCost: 3,          // 💧 на озеленение гекса
    meltAmount: 8,         // 💧 с растопленного льда
    startWet: 12,          // стартовый запас на планете с океаном
    startDry: 0
  };

  const ERAS = [
    { id: 0, name: 'Выживание',    icon: '⛺', score: 0,   bonus: null,                        desc: 'Купол, фермы, шахты. Главное — не замёрзнуть.' },
    { id: 1, name: 'Заселение',    icon: '🏘', score: 45,  bonus: { metal: 40, bio: 25 },       desc: 'Жилые блоки, гидропоника, разведчики.' },
    { id: 2, name: 'Индустрия',    icon: '🏭', score: 120, bonus: { metal: 80, sci: 12 },       desc: 'Литейные, реакторы, тяжёлые мехи.' },
    { id: 3, name: 'Биоинженерия', icon: '🧬', score: 230, bonus: { bio: 90, sci: 25 },        desc: 'Генлаборатории, дроны, медики.' },
    { id: 4, name: 'Сингулярность', icon: '🌌', score: 400, bonus: { sci: 70, metal: 60 },      desc: 'ИИ-ядра и титаны. Планета под контролем.' }
  ];

  /**
   * Дерево технологий: 4 ветки по 3–4 узла.
   * req — обязательные технологии-предшественники.
   */
  const TECH_BRANCHES = {
    bio: { name: 'Биология', icon: '🌿' },
    ind: { name: 'Промышленность', icon: '🏭' },
    eng: { name: 'Инженерия', icon: '🛰' },
    mil: { name: 'Военное дело', icon: '⚔️' }
  };

  const TECHS = [
    { id: 'agro',        branch: 'bio', tier: 1, name: 'Агрокультура',           icon: '🌾', cost: 6,  req: [],               desc: 'Фермы дают +2 еды' },
    { id: 'hydroponics', branch: 'bio', tier: 2, name: 'Гидропоника',            icon: '🌱', cost: 16, req: ['agro'],         desc: '+2 биомассы каждый ход' },
    { id: 'atmo',        branch: 'bio', tier: 2, name: 'Атмосферный генератор',  icon: '🌫️', cost: 14, req: ['agro'],         desc: '+0.08 атмосферы каждый ход' },
    { id: 'genetics',    branch: 'bio', tier: 3, name: 'Генная адаптация',       icon: '🧬', cost: 28, req: ['hydroponics'],  desc: '+8 к лимиту населения' },

    { id: 'deep',        branch: 'ind', tier: 1, name: 'Глубокое бурение',       icon: '⛏️', cost: 8,  req: [],               desc: 'Шахты дают +1 металла' },
    { id: 'refining',    branch: 'ind', tier: 2, name: 'Обогащение руды',        icon: '🏭', cost: 16, req: ['deep'],         desc: '+2 металла каждый ход' },
    { id: 'logistics',   branch: 'ind', tier: 3, name: 'Логистика',              icon: '📦', cost: 22, req: ['refining'],     desc: 'Постройки дешевле на 15%' },
    { id: 'fusion',      branch: 'ind', tier: 3, name: 'Термоядерный реактор',   icon: '⚛️', cost: 26, req: ['refining'],     desc: '+3 энергии кораблю каждый ход' },

    { id: 'cool',        branch: 'eng', tier: 1, name: 'Теплоотводы',            icon: '❄️', cost: 10, req: [],               desc: 'Охлаждение −16K вместо −9K' },
    { id: 'shield',      branch: 'eng', tier: 1, name: 'Радиационные щиты',      icon: '☢️', cost: 10, req: [],               desc: '−3 радиации каждый ход' },
    { id: 'drone',       branch: 'eng', tier: 2, name: 'Дроны-строители',        icon: '🛠️', cost: 14, req: ['cool'],         desc: 'Терраформ на 1 ход быстрее' },
    { id: 'orbital',     branch: 'eng', tier: 3, name: 'Орбитальная верфь',      icon: '🛰', cost: 36, req: ['drone', 'fusion'], desc: 'Открывает Космодром' },

    { id: 'turrets',     branch: 'mil', tier: 1, name: 'Автотурели',             icon: '🔫', cost: 12, req: [],               desc: '+8 к защите колонии' },
    { id: 'weapons',     branch: 'mil', tier: 2, name: 'Плазменное оружие',      icon: '⚡', cost: 20, req: ['turrets'],      desc: 'Штурмовик +3 урона' },
    { id: 'armor',       branch: 'mil', tier: 2, name: 'Композитная броня',      icon: '🛡️', cost: 18, req: ['turrets'],      desc: 'Штурмовик +6 HP' }
  ];

  /** Планеты звёздной системы. */
  const PLANETS = [
    {
      sky: { bg: 0x060a14, fog: 0x0a1626, dens: 0.010, sun: 0xfff2d8, sunI: 1.0,
             hemiSky: 0xa8c8ff, hemiGround: 0x241a33, hemiI: 0.5, rim: 0x4a78ff, rimI: 0.5,
             glow: 0x7fd6ff, particle: 'dust', pColor: 0xcfeaff, pSize: 0.06, pSpeed: 0.3,
             distant: { color: 0x4a86d8, emissive: 0x0b1c33, size: 15, moon: true, moonColor: 0xd8d2c0, moonSize: 4 } },
      orbit: { moons: [{ size: 0.075, r: 4.6, speed: 1.0, color: 0xd8d2c0, tilt: 0.18 }], station: true, sunSize: 9, sunColor: 0xfff2d8 },
      id: 'kepler', name: 'Кеплер-442b', icon: '🌍', tag: 'Тёплый мир',
      atmo: 2, temp: 291, grav: 1.1, rad: 12, water: true, res: { bio: 6, metal: 4, rare: 2 },
      desc: 'Мягкий климат, есть вода. Идеальная цель для первой колонии.',
      pal: { desert: [0xe4c48e, 0xa88a58], rock: [0x968f86, 0x5f5952], toxic: [0x93c33e, 0x55781f], ocean: [0x2f9ecb, 0x145a7d], ice: [0xdceef8, 0x93b2c4], biome: [0x6cc44c, 0x3a7d2a] },
      weights: { desert: 44, rock: 12, toxic: 8, ocean: 8, ice: 4, crater: 5, vein: 4, biome: 8 }
    },
    {
      sky: { bg: 0x0a0806, fog: 0x1c1408, dens: 0.014, sun: 0xffd9a0, sunI: 1.05,
             hemiSky: 0xffc98a, hemiGround: 0x3a2a18, hemiI: 0.55, rim: 0xff9a4a, rimI: 0.35,
             glow: 0xffc98a, particle: 'dust', pColor: 0xd9b884, pSize: 0.07, pSpeed: 0.55,
             distant: { color: 0xd8a05a, emissive: 0x2a1a08, size: 19, ring: true, ringColor: 0xe8c894, moon: false } },
      orbit: { moons: [{ size: 0.085, r: 5.2, speed: 0.8, color: 0xc9b48f, tilt: 0.3 }, { size: 0.045, r: 3.4, speed: 1.6, color: 0x9a8b74, tilt: -0.5 }], debris: true, sunSize: 10, sunColor: 0xffd9a0 },
      id: 'gliese', name: 'Глизе-667C', icon: '🪐', tag: 'Сухой мир',
      atmo: 2, temp: 276, grav: 1.3, rad: 28, water: true, res: { bio: 4, metal: 6, rare: 3 },
      desc: 'Разрежённый воздух и пыльные бури. Металла много.',
      pal: { desert: [0xd8a86a, 0x9c7a44], rock: [0x8b8276, 0x584f45], toxic: [0xa4c33c, 0x5f6d1c], ocean: [0x3f9bc4, 0x1d5c7c], ice: [0xe6f4fb, 0x9cb8c6], biome: [0x84b44c, 0x486f2a] },
      weights: { desert: 42, rock: 16, toxic: 7, ocean: 5, ice: 4, crater: 8, vein: 6, biome: 3 }
    },
    {
      sky: { bg: 0x0c0406, fog: 0x240a10, dens: 0.016, sun: 0xff8a6a, sunI: 1.1,
             hemiSky: 0xff7a5a, hemiGround: 0x2a0a12, hemiI: 0.45, rim: 0xff4a3d, rimI: 0.6,
             glow: 0xff6a4a, particle: 'embers', pColor: 0xff8a4a, pSize: 0.05, pSpeed: 0.8,
             distant: { color: 0xc04a3a, emissive: 0x3a0e08, size: 24, moon: false, sunSize: 18 } },
      orbit: { moons: [], debris: true, sunSize: 14, sunColor: 0xff8a6a },
      id: 'trappist', name: 'TRAPPIST-1e', icon: '🔴', tag: 'Красный карлик',
      atmo: 1, temp: 254, grav: 0.9, rad: 55, water: false, res: { bio: 2, metal: 7, rare: 5 },
      desc: 'Токсичная пустошь и радиация. Нужна полная очистка.',
      pal: { desert: [0xc49468, 0x86623c], rock: [0x7e7480, 0x4d4754], toxic: [0x8fc930, 0x4e6c16], ocean: [0x2c8cb8, 0x12506e], ice: [0xd2e6f0, 0x87a2b0], biome: [0x5ea63c, 0x33661f] },
      weights: { desert: 30, rock: 12, toxic: 30, ocean: 2, ice: 6, crater: 9, vein: 5, biome: 1 }
    },
    {
      sky: { bg: 0x02030a, fog: 0x05070f, dens: 0.008, sun: 0xdfe8ff, sunI: 1.25,
             hemiSky: 0x8899bb, hemiGround: 0x101018, hemiI: 0.35, rim: 0x3a4a7a, rimI: 0.3,
             glow: 0x445a8a, particle: 'none', pColor: 0xffffff, pSize: 0.05, pSpeed: 0.2,
             distant: { color: 0x2a2a34, emissive: 0x0a0a10, size: 12, moon: true, moonColor: 0x8a8a96, moonSize: 3, sunSize: 14 } },
      orbit: { moons: [{ size: 0.05, r: 3.8, speed: 1.2, color: 0x8a8a96, tilt: 0.1 }], debris: true, sunSize: 6, sunColor: 0xdfe8ff },
      id: 'proxima', name: 'Проксима-b', icon: '🌑', tag: 'Мёртвый мир',
      atmo: 0, temp: 232, grav: 1.2, rad: 82, water: false, res: { bio: 1, metal: 8, rare: 6 },
      desc: 'Нет атмосферы, жёсткая радиация. Испытание для командира.',
      pal: { desert: [0xab8f70, 0x6e5c46], rock: [0x736d74, 0x454049], toxic: [0x7cbb28, 0x44600f], ocean: [0x24709a, 0x0f425c], ice: [0xc6dae6, 0x7a94a2], biome: [0x4f9336, 0x2a561c] },
      weights: { desert: 28, rock: 20, toxic: 22, ocean: 0, ice: 9, crater: 12, vein: 6, biome: 0 }
    },
    {
      sky: { bg: 0x0a0603, fog: 0x2a1a08, dens: 0.019, sun: 0xffc46a, sunI: 1.15,
             hemiSky: 0xffc07a, hemiGround: 0x33220c, hemiI: 0.6, rim: 0xffa03a, rimI: 0.45,
             glow: 0xffb44a, particle: 'dust', pColor: 0xffd08a, pSize: 0.065, pSpeed: 0.4,
             distant: { color: 0xe0b070, emissive: 0x33220c, size: 21, ring: true, ringColor: 0xf0d6a8, moon: true } },
      orbit: { moons: [{ size: 0.08, r: 5.0, speed: 0.9, color: 0xe0cfa8, tilt: 0.25 }, { size: 0.05, r: 3.6, speed: 1.5, color: 0xb9a684, tilt: -0.35 }], station: true, sunSize: 11, sunColor: 0xffc46a },
      id: 'hd40307', name: 'HD-40307g', icon: '🌫️', tag: 'Плотная атмосфера',
      atmo: 4, temp: 308, grav: 1.6, rad: 30, water: true, res: { bio: 5, metal: 5, rare: 4 },
      desc: 'Плотный воздух и жара. Нужно охлаждение.',
      pal: { desert: [0xd4a86c, 0x96743c], rock: [0x958a7e, 0x5e5650], toxic: [0xa6c93a, 0x5d701a], ocean: [0x3aa4d0, 0x1a678c], ice: [0xdaf0fb, 0x91aebc], biome: [0x6abc46, 0x387428] },
      weights: { desert: 40, rock: 11, toxic: 12, ocean: 10, ice: 3, crater: 6, vein: 4, biome: 9 }
    },
    {
      sky: { bg: 0x040810, fog: 0x0a1a2a, dens: 0.013, sun: 0xd8ecff, sunI: 0.95,
             hemiSky: 0xcfe6ff, hemiGround: 0x1a2434, hemiI: 0.55, rim: 0x6aa8ff, rimI: 0.5,
             glow: 0x9fd8ff, particle: 'snow', pColor: 0xffffff, pSize: 0.075, pSpeed: 0.35,
             distant: { color: 0x9fd0f0, emissive: 0x102838, size: 17, ring: true, ringColor: 0xcfe8ff, moon: true, moonColor: 0xe8f4ff } },
      orbit: { moons: [{ size: 0.07, r: 4.4, speed: 1.1, color: 0xe8f4ff, tilt: 0.22 }, { size: 0.05, r: 5.8, speed: 0.7, color: 0xbfd8ea, tilt: -0.4 }], sunSize: 8, sunColor: 0xd8ecff },
      id: 'wolf', name: 'Вольф-1061c', icon: '🧿', tag: 'Ледяной рубеж',
      atmo: 2, temp: 262, grav: 1.4, rad: 41, water: true, res: { bio: 3, metal: 6, rare: 5 },
      desc: 'Ледники и редкие элементы. Холодно, но жить можно.',
      pal: { desert: [0xc9c6bc, 0x8b8880], rock: [0x8b919c, 0x565c68], toxic: [0x90bd32, 0x516a12], ocean: [0x3ea2c6, 0x1a6382], ice: [0xe8f8ff, 0xa2c2d2], biome: [0x6cb04c, 0x366e26] },
      weights: { desert: 24, rock: 14, toxic: 9, ocean: 6, ice: 26, crater: 7, vein: 6, biome: 2 }
    }
  ];

  /** ИИ-фракции. */
  /** Уровни развития колонии — бесконечный прогресс. */
  const COLONY_LEVELS = [
    { score: 0,   name: 'Аванпост' },
    { score: 30,  name: 'Поселение' },
    { score: 75,  name: 'Город' },
    { score: 140, name: 'Мегаполис' },
    { score: 230, name: 'Столица мира' },
    { score: 360, name: 'Планетарная сеть' },
    { score: 540, name: 'Орбитальная держава' },
    { score: 780, name: 'Межзвёздный узел' }
  ];

  /** Дипломатия. */
  const DIPLOMACY = {
    pactCost: { metal: 30 },
    pactGain: 22,
    pactIncome: 2,
    giftCost: { bio: 25 },
    giftGain: 12,
    techCost: { sci: 45 },
    techGain: 15,
    warPenalty: 55,
    trade: {
      metal_bio: { from: 'metal', amount: 20, to: 'bio', rate: 0.55 },
      bio_metal: { from: 'bio', amount: 20, to: 'metal', rate: 0.65 },
      sci_gem: { from: 'sci', amount: 12, to: 'crystals', rate: 0.35 }
    },
    raidRelation: 25,
    raidEvery: 4,
    raidDamage: 9
  };
  CONFIG.DIPLOMACY = DIPLOMACY;

  /** Перелёт на другую планету. */
  const SPACEPORT = {
    levelIndex: 2,          // нужен уровень «Город»
    tech: 'orbital',        // и технология орбитальной верфи
    carry: { metal: 0.35, bio: 0.35, sci: 0.5 },
    fuelSci: 10
  };
  CONFIG.SPACEPORT = SPACEPORT;

  const FACTIONS = [
    { id: 'helios', name: 'Консорциум «Гелиос»', short: 'Гелиос', color: 0xffb347, css: '#ffb347' },
    { id: 'nova',   name: 'Синдикат «Нова»',     short: 'Нова',   color: 0xff5ad0, css: '#ff5ad0' }
  ];

  const EVENTS = [
    { id: 'storm',  icon: '🌪️', text: 'Пыльная буря: −10 энергии', apply: (s) => { s.ship.energy = Math.max(0, s.ship.energy - 10); } },
    { id: 'meteor', icon: '☄️', text: 'Метеорит: +14 металла', apply: (s) => { s.res.metal += 14; } },
    { id: 'rad',    icon: '☢️', text: 'Вспышка радиации: +6 радиации', apply: (s) => { s.planet.rad = Math.min(100, s.planet.rad + 6); } },
    { id: 'bloom',  icon: '🌼', text: 'Вспышка биомассы: +10 биомассы', apply: (s) => { s.res.bio += 10; } },
    { id: 'signal', icon: '📡', text: 'Сигнал с орбиты: +1 наука', apply: (s) => { s.res.sci += 1; } }
  ];

  /** Фракции игрока: выбор в начале партии. */
  const PLAYER_FACTIONS = [
    {
      id: 'helios', name: 'Консорциум «Гелиос»', short: 'Гелиос', icon: '⚙️', css: '#ffb347',
      desc: '+25% металла, постройки дешевле на 15%', unique: 'excavator',
      mods: { metal: 0.25, buildCost: -0.15 }
    },
    {
      id: 'nova', name: 'Академия «Нова»', short: 'Нова', icon: '🔬', css: '#59e0ff',
      desc: '+30% науки, старт с +25 🔬 и разведчиком', unique: 'savant',
      mods: { sci: 0.3, startSci: 25 }
    },
    {
      id: 'verdant', name: 'Симбиоз «Вердант»', short: 'Вердант', icon: '🌿', css: '#6dffa0',
      desc: '+30% биомассы, население растёт быстрее', unique: 'gardener',
      mods: { bio: 0.3, pop: 0.35 }
    },
    {
      id: 'vanguard', name: 'Легион «Авангард»', short: 'Авангард', icon: '⚔️', css: '#ff6b6b',
      desc: '+25% урона юнитов, найм дешевле на 20%', unique: 'raider',
      mods: { atk: 0.25, unitCost: -0.2 }
    }
  ];

  /** Уровни сложности. */
  const DIFFICULTY = {
    easy: {
      name: 'Лёгкая', icon: '🌱', resMul: 1.3, aiAggro: 0.6, raidMul: 0.6,
      start: { metal: 60, bio: 30, sci: 12 }, crystals: 25,
      desc: 'Щедрые ресурсы, соседи почти не нападают'
    },
    normal: {
      name: 'Обычная', icon: '⚖️', resMul: 1.0, aiAggro: 1, raidMul: 1,
      start: {}, crystals: 0,
      desc: 'Сбалансированная партия — как задумано'
    },
    hard: {
      name: 'Сложная', icon: '🔥', resMul: 0.82, aiAggro: 1.6, raidMul: 1.5,
      start: { metal: -20 }, crystals: 0,
      desc: 'Скудные ресурсы и агрессивные соседи'
    }
  };

  /** Промокоды (вводятся в меню). */
  const PROMO = {
    STELLAR2026: { crystals: 200, desc: '+200 💎 на корабль' },
    EXODUS:      { res: { metal: 250, bio: 150, sci: 80 }, desc: '+250 ⛓ +150 🌿 +80 🔬' },
    WELCOME:     { crystals: 75, desc: '+75 💎 новичкам' },
    ERAJUMP:     { res: { sci: 120 }, desc: '+120 🔬 на исследования' },
    ADMIN:       { admin: true, desc: 'АДМИН: всё бесплатно, без набегов' }
  };

  /** Рулетка на гексах-аномалиях. */
  const ROULETTE = [
    { id: 'metal',    icon: '⛓', label: 'Металл',    weight: 22, amount: [40, 80], res: 'metal' },
    { id: 'bio',      icon: '🌿', label: 'Биомасса',  weight: 20, amount: [35, 70], res: 'bio' },
    { id: 'sci',      icon: '🔬', label: 'Наука',      weight: 16, amount: [15, 35], res: 'sci' },
    { id: 'crystals', icon: '💎', label: 'Кристаллы', weight: 14, amount: [10, 25], res: 'crystals' },
    { id: 'energy',   icon: '⚡', label: 'Энергия',   weight: 10, amount: [25, 45], res: 'energy' },
    { id: 'unit',     icon: '🚀', label: 'Юнит',      weight: 10 },
    { id: 'tech',     icon: '📘', label: 'Технология', weight: 6 },
    { id: 'jackpot',  icon: '🌟', label: 'ДЖЕКПОТ',   weight: 2 }
  ];

  /** Награды за колонизацию и основание поселений. */
  const COLONY_REWARD = {
    crystals: 45,
    res: { metal: 60, bio: 40, sci: 15 },
    era: 1
  };

  SF.CONFIG = CONFIG;
  SF.ATMOSPHERES = ATMOSPHERES;
  SF.TILES = TILES;
  SF.ACTIONS = ACTIONS;
  SF.BUILDINGS = BUILDINGS;
  /** Действия юнитов: что умеет каждый тип. */
  const ABILITIES = {
    found:   { icon: '🏘', name: 'Основать поселение', hint: 'Новое поселение: +1 житель, растёт само' },
    improve: { icon: '🏗', name: 'Улучшения гекса', hint: 'Ферма, шахта или генератор на этом гексе' },
    attack:  { icon: '⚔', name: 'Атака', hint: 'Удар по кораблю или колонии соперника рядом' },
    turret:  { icon: '🛡', name: 'Построить турель', cost: { metal: 10 }, hint: 'Снижает урон набегов на колонию' },
    repair:  { icon: '🔧', name: 'Ремонт колонии', hint: '+8 прочности колонии' },
    mine:    { icon: '⛏', name: 'Разработать жилу', hint: 'Разовый ресурс с гекса (3 раза)' },
    scout:   { icon: '👁', name: 'Разведать', hint: 'Открывает туман вокруг юнита' },
    heal:    { icon: '💚', name: 'Лечить', hint: 'Соседним юнитам и колонии +5 HP' },
    study:   { icon: '📘', name: 'Анализ', hint: '+5 🔬 сразу' },
    green:   { icon: '🌱', name: 'Озеленить', hint: 'Гекс становится биомом' },
    fortify: { icon: '🛡', name: 'Окопаться', hint: 'Лечит юнита, следующий удар ×1.5' },
    melt:    { icon: '🧊', name: 'Растопить лёд', hint: 'Лёд → проталина, +8 💧 в запас' },
    retire:  { icon: '💰', name: 'Демобилизовать', hint: 'Распустить юнит: вернёт половину стоимости' },
    garrison: { icon: '🛡', name: 'В гарнизон', hint: 'Закрепить юнит в колонии: +оборона, ходы не тратятся' },
    contract: { icon: '🤝', name: 'Контракт', hint: 'Продать юнит дружественной фракции за кристаллы' }
  };

  /* Звания ветеранов: опыт за бои, прибавка к атаке и прочности. */
  const RANKS = [
    { xp: 0,  name: '',        stars: '',    atk: 0, hp: 0 },
    { xp: 20, name: 'Ветеран', stars: '★',   atk: 1, hp: 2 },
    { xp: 50, name: 'Гвардия', stars: '★★',  atk: 2, hp: 5 },
    { xp: 90, name: 'Легенда', stars: '★★★', atk: 3, hp: 9 }
  ];

  /* Трофеи: что остаётся на поле боя после победы. */
  const TROPHY = {
    unit:   { metal: 6,  bio: 2 },
    colony: { metal: 25, sci: 8 }
  };

  /* Гарнизон: сколько обороны даёт один закреплённый юнит. */
  const GARRISON = { def: 6 };

  /* Орбитальный ангар: сколько ветеранов можно увезти на следующую планету. */
  const ROSTER = { cap: 4 };

  /* Галактический совет: задания, репутация, санкции. */
  const COUNCIL = {
    startRep: 50,          // стартовая репутация
    taskEvery: 6,          // новый запрос не чаще, чем раз в N ходов
    deadline: 10,          // ходов на выполнение
    rewardGems: [6, 14],   // кристаллы за выполнение
    rewardRep: 8,
    failRep: 8,
    sanctionTurns: 6,      // сколько ходов действуют санкции
    sanctionPrice: 1.25,   // наценка на торговлю под санкциями
    allyRep: 75,           // «патрон»: +1 💎 за ход
    hostileRep: 22,        // ниже этого совет шлёт флот
    fleetEvery: 6,         // как часто приходит флот совета
    attackNeutralRep: 6,   // удар по нейтралу
    attackCouncilRep: 14   // удар по члену совета
  };

  /* Переподготовка: боевой юнит после победы не пропадает, а становится
     специалистом за долю цены. fee — доля стоимости цели. */
  const RETRAIN = {
    from: ['trooper', 'mech', 'titan', 'drone', 'raider'],
    targets: ['worker', 'scout', 'engineer', 'medic'],
    fee: 0.4
  };

  const UNIT_ACTIONS = {
    settler: ['found'],
    worker: ['improve'],
    engineer: ['improve', 'turret', 'repair', 'melt'],
    excavator: ['improve', 'mine', 'melt'],
    scout: ['scout'],
    drone: ['scout'],
    medic: ['heal'],
    savant: ['study'],
    gardener: ['green'],
    trooper: ['attack', 'fortify', 'garrison'],
    mech: ['attack', 'fortify', 'garrison'],
    titan: ['attack', 'fortify', 'garrison'],
    raider: ['attack', 'fortify', 'garrison']
  };

  SF.UNITS = UNITS;
  SF.IMPROVEMENTS = IMPROVEMENTS;
  SF.IMPROVE_MAX_LEVEL = IMPROVE_MAX_LEVEL;
  SF.ABILITIES = ABILITIES;
  SF.UNIT_ACTIONS = UNIT_ACTIONS;
  SF.RETRAIN = RETRAIN;
  SF.RANKS = RANKS;
  SF.TROPHY = TROPHY;
  SF.GARRISON = GARRISON;
  SF.ROSTER = ROSTER;
  SF.COUNCIL = COUNCIL;
  SF.COLONY_LEVELS = COLONY_LEVELS;
  SF.DIPLOMACY = DIPLOMACY;
  SF.TECHS = TECHS;
  SF.TECH_BRANCHES = TECH_BRANCHES;
  SF.PLANETS = PLANETS;
  SF.FACTIONS = FACTIONS;
  SF.EVENTS = EVENTS;
  SF.ERAS = ERAS;
  SF.PLAYER_FACTIONS = PLAYER_FACTIONS;
  /* Площадки высадки: место старта меняет условия партии.
     diff — «сложность старта» (1..3), aggro — множитель агрессии ИИ,
     scan — бонус к радиусу обзора (высота = видно дальше). */
  const SITE_TRAITS = {
    plain: {
      name: 'Равнина', icon: '🌿', diff: 1, aggro: 0.9, scan: 0,
      res: { metal: 20, bio: 45, sci: 5 }, energy: 0,
      desc: 'Мягкий старт: еда и биомасса под рукой'
    },
    coast: {
      name: 'Побережье', icon: '🌊', diff: 1, aggro: 1.0, scan: 0,
      res: { metal: 10, bio: 60, sci: 10 }, energy: 20,
      desc: 'Вода рядом — колония растёт быстрее'
    },
    hill: {
      name: 'Предгорья', icon: '⛰', diff: 2, aggro: 1.05, scan: 1,
      res: { metal: 60, bio: 5, sci: 10 }, energy: 0,
      desc: 'Металл под ногами, биомассы в обрез'
    },
    plateau: {
      name: 'Горное плато', icon: '🏔', diff: 3, aggro: 1.15, scan: 1,
      res: { metal: 90, bio: -10, sci: 20 }, energy: -20,
      desc: 'Неприступно, но голодно и далеко от воды'
    },
    polar: {
      name: 'Полярный край', icon: '❄️', diff: 3, aggro: 1.2, scan: 0,
      res: { metal: 25, bio: -25, sci: 55 }, energy: -10,
      desc: 'Наука и радиация: соседи жмутся ближе'
    }
  };

  SF.WATER = WATER;
  SF.COLONY_SPECS = COLONY_SPECS;
  SF.SITE_TRAITS = SITE_TRAITS;
  SF.DIFFICULTY = DIFFICULTY;
  SF.PROMO = PROMO;
  SF.ROULETTE = ROULETTE;
  SF.COLONY_REWARD = COLONY_REWARD;
})(window);
