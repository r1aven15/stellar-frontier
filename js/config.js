/* ============================================================
   Stellar Frontier: Exodus — конфигурация и статические данные
   Никаких магических чисел в коде игры: всё здесь.
   ============================================================ */
(function (root) {
  'use strict';

  const SF = root.SF || (root.SF = {});

  /** Основные константы баланса. */
  const CONFIG = {
    GRID: 16,                 // размер поля (16x16)
    TILE: 1,                  // мировой размер клетки
    CAM_DIST: 30,
    CAM_PITCH: 35.264 * Math.PI / 180,
    ZOOM_MIN: 0.6,
    ZOOM_MAX: 3.2,
    ZOOM_START: 1.0,

    SHIP_ENERGY_MAX: 100,
    SHIP_MOVE_COST: 7,
    SHIP_ENERGY_REGEN: 9,

    TURN_ENERGY_REGEN: 8,

    COLONY_POP_GOAL: 10,
    COLONY_START_POP: 1,
    COLONY_FOOD_PER_POP: 1,
    COLONY_FOOD_PER_FARM: 4,
    COLONY_BASE_FOOD: 3,
    COLONY_POP_FOOD_COST: 5,

    TARGET_TEMP: 288,
    TEMP_TOLERANCE: 30,
    RAD_MAX_COLONY: 45,

    SAVE_KEY: 'stellar_frontier_save_v1',

    NEST_COUNT: 2,
    NEST_MIN_DIST: 5,
    NEST_RAID_EVERY: 5,
    NEST_THREAT_START: 1,
    TURRET_DEFENSE: 2
  };

  /** Уровни атмосферы (индекс = уровень). */
  const ATMOSPHERES = ['Отсутствует', 'Токсичная', 'Разрежённая', 'Пригодная', 'Плотная'];

  /** Типы клеток. h — высота верхней грани, c — цвета [верх, бок]. */
  const TILES = {
    ocean:  { name: 'Океан',      icon: '🌊', h: 0.06, top: 0x2fa8d8, side: 0x16688f, water: true,  walk: false, y: { bio: 1 } },
    ice:    { name: 'Лёд',        icon: '🧊', h: 0.40, top: 0xd8f2ff, side: 0x8fb6c8, walk: true,  y: { water: 1 } },
    rock:   { name: 'Скалы',      icon: '🪨', h: 0.52, top: 0x8a8f9c, side: 0x5b606c, walk: true,  y: { metal: 1 } },
    desert: { name: 'Пустыня',    icon: '🏜️', h: 0.33, top: 0xdcb87a, side: 0xa8854f, walk: true,  y: {} },
    toxic:  { name: 'Токс. почва',icon: '☣️', h: 0.33, top: 0x93c22e, side: 0x5d7d18, walk: true,  y: { bio: 1 }, rad: 6 },
    crater: { name: 'Кратер',     icon: '🕳️', h: 0.24, top: 0x6a6460, side: 0x443f3e, walk: true,  y: {} },
    vein:   { name: 'Жила',       icon: '💎', h: 0.42, top: 0x9d8f6e, side: 0x6b6048, walk: true,  y: { metal: 2, rare: 1 } },
    biome:  { name: 'Биом',       icon: '🌿', h: 0.36, top: 0x66c44a, side: 0x3d8a30, walk: true,  y: { bio: 2 } }
  };

  /** Действия терраформирования. */
  const ACTIONS = {
    cleanse: { name: 'Очистить',  icon: '🧪', from: ['toxic'],                 to: 'desert', cost: { energy: 14, metal: 2 }, turns: 2, rad: -9,  hint: 'Токсичная почва → пустыня. Снижает радиацию.' },
    flood:   { name: 'Затопить',  icon: '💧', from: ['desert', 'crater'],      to: 'ocean',  cost: { energy: 20 },            turns: 3, water: 1, hint: 'Создаёт водоём. Повышает влажность планеты.' },
    green:   { name: 'Озеленить', icon: '🌱', from: ['desert', 'toxic'],       to: 'biome',  cost: { energy: 16, bio: 4 },    turns: 2, atmo: 0.4, hint: 'Пустыня → биом. Главный шаг к пригодной атмосфере.' },
    heat:    { name: 'Нагреть',   icon: '🔥', from: '*',                        to: null,     cost: { energy: 11 },            turns: 1, temp: +9, hint: 'Поднимает температуру планеты на 9K.' },
    cool:    { name: 'Охладить',  icon: '❄️', from: '*',                        to: null,     cost: { energy: 11 },            turns: 1, temp: -9, hint: 'Снижает температуру планеты на 9K.' }
  };

  /** Постройки колонии. */
  const BUILDINGS = {
    farm: { name: 'Ферма',   icon: '🌾', cost: { metal: 18 }, desc: '+4 биомассы/ход' },
    mine: { name: 'Шахта',   icon: '⛏️', cost: { metal: 22 }, desc: '+2 металла/ход' },
    lab:  { name: 'Лаборатория', icon: '🔬', cost: { metal: 26, bio: 8 }, desc: '+1 наука, −1 радиация/ход' },
  turret: { name: 'Турель', icon: '🛡️', cost: { metal: 24 }, desc: '+2 обороны колонии' }
  };

  /**
   * Планеты звёздной системы.
   * weights — распределение типов клеток при генерации.
   */
  const PLANETS = [
    {
      id: 'kepler', name: 'Кеплер-442b', icon: '🌍', tag: 'Тёплый мир',
      atmo: 2, temp: 291, grav: 1.1, rad: 12, water: true,
      res: { bio: 6, metal: 4, rare: 2 },
      desc: 'Мягкий климат, есть вода. Идеальная цель для первой колонии.',
      pal: { desert: [0xe0c07a, 0xa8854f], rock: [0x9aa0ad, 0x666b78], toxic: [0x9ecf3a, 0x5d7d18], ocean: [0x37b6e6, 0x1a6f96], ice: [0xdcf4ff, 0x8fb6c8], biome: [0x74cf52, 0x3d8a30] },
      weights: { desert: 46, rock: 13, toxic: 8, ocean: 6, ice: 5, crater: 5, vein: 4, biome: 8 }
    },
    {
      id: 'gliese', name: 'Глизе-667C', icon: '🪐', tag: 'Сухой мир',
      atmo: 2, temp: 276, grav: 1.3, rad: 28, water: true,
      res: { bio: 4, metal: 6, rare: 3 },
      desc: 'Разрежённый воздух и пыльные бури. Металла много.',
      pal: { desert: [0xd8a868, 0x9c7a40], rock: [0x8f8578, 0x5e574d], toxic: [0xa8c43a, 0x62701a], ocean: [0x3f9ec4, 0x1f6080], ice: [0xe6f6ff, 0x9cbccb], biome: [0x86b84a, 0x4a7a28] },
      weights: { desert: 46, rock: 15, toxic: 7, ocean: 5, ice: 4, crater: 8, vein: 5, biome: 3 }
    },
    {
      id: 'trappist', name: 'TRAPPIST-1e', icon: '🔴', tag: 'Красный карлик',
      atmo: 1, temp: 254, grav: 0.9, rad: 55, water: false,
      res: { bio: 2, metal: 7, rare: 5 },
      desc: 'Токсичная почва, радиация. Нужна полная очистка.',
      pal: { desert: [0xc09060, 0x84603a], rock: [0x7d7480, 0x504a58], toxic: [0x8fd02e, 0x4f6f14], ocean: [0x2f8fbc, 0x155a7c], ice: [0xcfe6f2, 0x8aa6b4], biome: [0x5ea83c, 0x356b22] },
      weights: { desert: 34, rock: 13, toxic: 26, ocean: 2, ice: 6, crater: 10, vein: 5, biome: 1 }
    },
    {
      id: 'proxima', name: 'Проксима-b', icon: '🌑', tag: 'Мёртвый мир',
      atmo: 0, temp: 232, grav: 1.2, rad: 82, water: false,
      res: { bio: 1, metal: 8, rare: 6 },
      desc: 'Нет атмосферы, жёсткая радиация. Испытание для командира.',
      pal: { desert: [0xa88c6c, 0x6e5a42], rock: [0x6f6a74, 0x46424c], toxic: [0x7dbf28, 0x456312], ocean: [0x2878a0, 0x124a66], ice: [0xc4dbe6, 0x7e98a6], biome: [0x4f9636, 0x2c5c1e] },
      weights: { desert: 30, rock: 20, toxic: 20, ocean: 0, ice: 9, crater: 12, vein: 5, biome: 0 }
    },
    {
      id: 'hd40307', name: 'HD-40307g', icon: '🌫️', tag: 'Плотная атмосфера',
      atmo: 4, temp: 308, grav: 1.6, rad: 30, water: true,
      res: { bio: 5, metal: 5, rare: 4 },
      desc: 'Плотный воздух и жара. Нужно охлаждение.',
      pal: { desert: [0xd4a468, 0x9a7438], rock: [0x958a7e, 0x605850], toxic: [0xa6cc38, 0x5f721a], ocean: [0x3aa8d0, 0x1c6c8e], ice: [0xdaf2ff, 0x93b4c2], biome: [0x6cc046, 0x3a7f2a] },
      weights: { desert: 44, rock: 11, toxic: 12, ocean: 9, ice: 3, crater: 6, vein: 4, biome: 9 }
    },
    {
      id: 'wolf', name: 'Вольф-1061c', icon: '🧿', tag: 'Ледяной рубеж',
      atmo: 2, temp: 262, grav: 1.4, rad: 41, water: true,
      res: { bio: 3, metal: 6, rare: 5 },
      desc: 'Ледники и редкие элементы. Холодно, но жить можно.',
      pal: { desert: [0xc8c8c0, 0x8e8e88], rock: [0x8a909c, 0x5a606c], toxic: [0x92c032, 0x556f14], ocean: [0x3fa8cc, 0x1e6a8a], ice: [0xeafaff, 0xa8c8d8], biome: [0x6cb44c, 0x3a7428] },
      weights: { desert: 24, rock: 14, toxic: 9, ocean: 6, ice: 26, crater: 7, vein: 5, biome: 2 }
    }
  ];

  /** Случайные события при смене хода. */
  const EVENTS = [
    { id: 'storm',   icon: '🌪️', text: 'Пыльная буря: −10 энергии', apply: (s) => { s.ship.energy = Math.max(0, s.ship.energy - 10); } },
    { id: 'meteor',  icon: '☄️', text: 'Метеорит: +14 металла',      apply: (s) => { s.res.metal += 14; } },
    { id: 'rad',     icon: '☢️', text: 'Вспышка радиации: +6 радиации', apply: (s) => { s.planet.rad = Math.min(100, s.planet.rad + 6); } },
    { id: 'bloom',   icon: '🌼', text: 'Вспышка биомассы: +10 биомассы', apply: (s) => { s.res.bio += 10; } },
    { id: 'signal',  icon: '📡', text: 'Сигнал с орбиты: +1 наука',    apply: (s) => { s.res.sci += 1; } }
  ];

  SF.CONFIG = CONFIG;
  SF.ATMOSPHERES = ATMOSPHERES;
  SF.TILES = TILES;
  SF.ACTIONS = ACTIONS;
  SF.BUILDINGS = BUILDINGS;

  /** Дерево технологий (покупается за науку). */
  SF.TECHS = [
    { id: 'agro',  name: 'Агрокультура',      icon: '🌾', cost: 6,  desc: 'Фермы дают +2 еды', effect: 'farm +2' },
    { id: 'deep',  name: 'Глубокое бурение',  icon: '⛏️', cost: 8,  desc: 'Шахты дают +1 металла', effect: 'mine +1' },
    { id: 'atmo',  name: 'Атмосферный генератор', icon: '🌫️', cost: 12, desc: '+0.08 атмосферы каждый ход', effect: 'atmo +0.08' },
    { id: 'cool',  name: 'Теплоотводы',       icon: '❄️', cost: 10, desc: 'Охлаждение −16K вместо −9K', effect: 'cool x1.8' },
    { id: 'shield',name: 'Радиационные щиты', icon: '☢️', cost: 10, desc: '−3 радиации каждый ход', effect: 'rad −3' },
    { id: 'drone', name: 'Дроны-строители',   icon: '🛠️', cost: 14, desc: 'Терраформирование на 1 ход быстрее', effect: 'work −1' }
  ];
  SF.PLANETS = PLANETS;
  SF.EVENTS = EVENTS;
})(window);
