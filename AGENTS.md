## Ссылки и деплой (добавлять в каждый ответ пользователю)

- **Игра (живая):** https://r1aven15.github.io/stellar-frontier/ — GitHub Pages, ветка `main`, корень.
- **Одиночный файл:** https://r1aven15.github.io/stellar-frontier/game.html (офлайн-запуск, 1.3 МБ).
- **APK:** https://github.com/r1aven15/stellar-frontier/blob/v314-big-planet/StellarFrontier-3.14.apk
  — внутри `assets/game.html` этой же версии. Подпись `STELLAR`, SHA-256 `3E:0E:40:48:…:BE:E6:46`:
  новый APK встаёт поверх старого, прогресс сохраняется. Ключ в репозиторий не кладём.
  **Проверяйте, что файл реально есть в ветке, на которую ссылаетесь:** 3.14 лежит только в
  `v314-big-planet`, в `main` его нет, поэтому `blob/main/StellarFrontier-3.14.apk` отдаёт 404,
  а вместе с ним и кнопка «APK» в меню (`https://r1aven15.github.io/stellar-frontier/StellarFrontier-3.14.apk`)
  до влития PR #10.
- **Предпросмотр до merge:** `cd audit/site && python3 -m http.server 12000`, ссылка вида
  `https://work-1-<id>.prod-runtime.all-hands.dev/` (порт 12000). Публичный URL отдаёт файлы
  из рабочей папки, поэтому проверяйте версию через `curl .../js/ui.js | grep VERSION`.
  **Сервер живёт только внутри сессии:** после перезапуска контейнера порт молчит и ссылка
  отдаёт 502 — поднимайте заново (`setsid python3 -m http.server 12000 --bind 0.0.0.0`)
  и проверяйте `curl -o /dev/null -w '%{http_code}' http://localhost:12000/index.html`.
- Pages собирается только из `main`: пока PR не влит, живая ссылка показывает предыдущую версию.
  Поэтому в ответе всегда пишите обе — живую и предпросмотр — и явно указывайте версии.

## Сборка APK (без Gradle)

- Набор: `StellarFrontier-3.13-build.zip` в корне репозитория → `android/BUILD.md`, `build_apk.sh`,
  `setup.sh`, `app/` (манифест, res, MainActivity), `www/` (исходники игры).
- `bash setup.sh` качает JDK 17 + cmdline-tools + `platforms;android-34` + `build-tools;34.0.0`
  (~450 МБ). В контейнере нет `unzip` — распаковать `cmdline.zip` питоном и `chmod +x bin/*`,
  лицензии: `yes | sdkmanager --licenses --sdk_root=...` (иначе пакеты молча не ставятся).
- Сборка: `KEYSTORE=... KS_PASS=... KEY_ALIAS=stellar KEY_PASS=... bash build_apk.sh <out.apk> <versionName> <versionCode>`.
  `versionCode` +1 каждый релиз: 3.4 → 34, 3.13 → 40, 3.14 → 41.
- Ключ `stellar.keystore` (alias `stellar`) лежит вне репозитория; без него скрипт подпишет
  отладочным ключом и обновление поверх установленной игры не встанет.
- Внутри APK `assets/game.html` — копия сборки. Приложение умеет подтягивать свежий `game.html`
  с `https://r1aven15.github.io/stellar-frontier/game.html` (MainActivity.downloadUpdate),
  но для новых установок APK всё равно пересобираем.
- После сборки: положить APK в корень репозитория и в `audit/site`, обновить `APK_FILE` в `js/ui.js`.

## Уровни построек (не ломать)

- `SF.IMPROVEMENTS[key].up` — массив уровней 2..3 (`{name, icon, cost, turns, yield, desc}`); уровень 1 берётся из корня объекта.
- `t.improve = {key, lvl, left, total, done, upgrading}`; `lvl` по умолчанию 1 (старые сейвы совместимы).
- `SF.state.improveSpec(tile)` → `{key, lvl, max, name, icon, yield, desc}`, `SF.state.improveNext(tile)` → следующий уровень или `null`, `SF.state.upgradeImprovement(state, unit)` — запускает апгрейд (доход не прерывается).
- Доход считается по `improveSpec(t).yield` в `endTurn` (шаг 1c), апгрейды тикают в 1b.
- 3D: `syncImprovements` строит доп. модули по `lvl`, «корону» на 3 ур., метки уровня у края гекса; хэш включает `lvl` и `upgrading`.

## Картинка карты (не ломать)

- `CONFIG.UNIT_SCALE` (2.0) — масштаб мешей юнитов; турели 1.4.
- Яркость: `toneMappingExposure = 1.0`, bloom `(0.16, 0.45, 0.95)`; сильный bloom даёт «молочную дымку» и выцветание.
- Туман: `FOG_COLOR 0x101d33`, разведанный-но-невидимый `0.3`, неразведанный `0.9` (два места: `buildTerrain` и `setFogTargets`).
- Насыщенность тайлов поднимается в `writeTileColor` через `base.offsetHSL(0, 0.13, -0.035)`.

## Юниты: модели и цвета (не ломать)

- `TEAM.player` (синий `0x2f7fd6`, кольцо `0x36b8f0`) и `TEAM.rival` (красный `0xc2402f`, кольцо `0xff5a3d`) в `js/render3d.js`.
- `makeUnitMesh(type, color, accent, ringColor)` — единственная точка входа; цвет берётся из `u.owner` (`syncPlayerUnits`).
- Хелперы: `roundSlab(w,d,h,r,mat)` (скруглённая плита на `ExtrudeGeometry`), `ballMesh`, `tubeMesh`, `ringMesh`, `teamRing`, `wheelSet`.
- Никаких `BoxGeometry` в юнитах — только скруглённые формы (`roundSlab` с малым радиусом даёт гранёный low-poly).
- Стиль по референс-паку (13 PNG, лежат в `/workspace/project/units_ref/`): матовые материалы (`unitMat`, roughness .85, flatShading), тёмный графит `PAL.dark` + светлые корпуса `PAL.light` + цветные панели `panelMat` (amber/red/teal/white/green/orange).
- `UNIT_SCALE = 2.4` — юнит занимает ~55% гекса; меньше 2.2 читается плохо на телефоне.
- Ориентир по весу: 4 юнита ≈ 80 мешей / 13k треугольников.

## Качество и «выцветание» карты

- `adaptQuality()` в `render3d.js`: первые 10 с не деградирует, порог 32 fps, нужно 2 плохих окна подряд (2.5 с каждое).
- quality 1 → без bloom + `pixelRatio min(dpr,1.5)`; quality 0 → карта теней 1024 (тени НЕ выключаем: без них картинка плоская).
- `buildScene()` ставит `fogAmt = fogTarget` сразу, чтобы карта не «проявлялась» в первые секунды.

# Stellar Frontier: Exodus — заметки для агентов

## Что это
Пошаговая 4X-стратегия (ванильный HTML/CSS/JS + Three.js) о колонизации планет.
Рабочая копия: `/workspace/stellar2/`. Деплой-репозиторий (GitHub Pages): `/workspace/stellar/`
→ https://r1aven15.github.io/stellar-frontier/

## Команды
```bash
# локальный сервер (dev)
cd /workspace/stellar2 && python3 -m http.server 8312

# одиночный офлайн-билд (инлайнит css/js/three.js из vendor/)
python3 build_single.py          # -> game.html (~930 КБ)

# APK (нужен JDK 17 + Android SDK build-tools 34)
/workspace/android/build_apk.sh  # -> /workspace/stellar2/StellarFrontier-2.0.apk

# деплой
cd /workspace/stellar && cp ../stellar2/{index.html,styles.css,game.html,*.apk} . && cp ../stellar2/js/*.js js/ \
  && git add -A && git commit -m "..." && git push
```

## Пакет 3.15 — производительность, доступность, контракты

### Графика и производительность
- **Статическая карта теней.** `sunLight.shadow.autoUpdate = false`; пересборка — только
  через `shadowDirty()` (вызывается из `syncUnits/syncPlayerUnits/syncTurrets/syncImprovements/
  syncOutposts/syncRewards/refreshAll`). Итог: 135 → 95 draw calls в устойчивом кадре.
- **`followSun()` квантует направление по ~5°**: пока камера стоит, теневой проход не идёт.
- **Прогрев шейдеров** `SF.render3d.prewarm()` возвращает число программ; вызывается из
  `startMission`/`loadFromData` под оверлеем `#loader` (`.loader.on`).
- **Качество** `setQuality('low'|'medium'|'high'|'auto')` → `applyQuality()`: DPR 1 / 1.35 / 2,
  тень 1024/2048 или выключена, bloom только на `high`, FXAA на `medium`.
  `adaptQuality()` поднимает уровень обратно, если кадры стабильно быстрые.
- **AO запечено в вершинные цвета** (`writeTileColor`): подошва гекса и низ стенок темнее,
  верхняя кромка подсвечена — без дополнительных проходов рендера.
- **Ночные огни колонии** — в тике: `L.dome.material.emissiveIntensity` растёт на теневой
  стороне (свет следует за камерой, поэтому города «просыпаются» при вращении глобуса).
- **Атмосфера** — `ShaderMaterial` с fresnel; для совместимости у материала есть
  псевдо-поля `color` и `opacity` (их читают тесты и старый код).
- **Освобождение ресурсов** `releaseGL()` в `orbit.js`/`flight.js`: диспозим геометрии и
  материалы сцены, **контекст не теряем** — `forceContextLoss()` ломает создание следующего
  рендерера в headless Chromium (проверено).

### Сохранения, доступность, контракты
- **`js/state.js`**: `snapshot`, `saveSlot(n)`, `loadSlot(n)`, `slotInfo(n)`, `clearSlot(n)`,
  `SLOTS = 3`. Автосейв (`SAVE_KEY`) слоты не трогает. `SF.game.loadFromData(data)` применяет
  сейв без перезагрузки страницы (миссия или галактика).
- **Модалка сохранений** `#saveModal` (`SF.ui.showSaves`): три слота, экспорт в JSON-файл,
  импорт файла. Открывается из меню или клавишей `B`.
- **Горячие клавиши** (`ui.js`): `Space/Enter` — ход, `Tab` — следующий юнит, `Esc` — закрыть
  модалку/снять выделение, `M` меню, `H` помощь, `G` цели, `J` журнал, `K` совет, `B` сохранения,
  `P` настройки. В полёте и на орбите буквы не перехватываются (там WASD/QE).
- **Доступность**: у всех `.modal` есть `role="dialog" aria-modal="true" aria-label`;
  `Tab` не выходит за пределы открытой модалки; `prefers-reduced-motion` глушит анимации;
  настройки `bigUi` (крупный интерфейс, `zoom` на `#ui`) и `contrastUi` (высокий контраст);
  `:focus-visible` и `env(safe-area-inset-*)`.
- **`js/contracts.js`** — три контракта галактики, считаются по журналу (`pioneer`, `colonist`,
  `master`): кристаллы + `galaxy.contractBonus` (до +15% стартовых ресурсов через
  `campaign.bonus`). UI — блок «Контракты галактики» в окне целей.
- **События миров** (`gameplay.js`): после 8-го хода с шансом 16% на освоенной планете
  срабатывает одно из пяти событий (метеорит, биомасса, архив, источник, беспорядки).
- **Музыка** `SF.music.setMood('calm'|'tense'|'combat')` плавно (1.2 с) меняет срез дрона и
  уровень «ветра»; `gameplay.updateMood()` выбирает настроение по врагам у колонии.

### Тесты
```bash
node audit/v315.cjs --url http://localhost:12000/index.html   # 22 проверки
node audit/perf.cjs  --url http://localhost:12000/index.html   # бюджет, --update для базы
python3 build_single.py --check                                # game.html свежий?
```
`audit/perf-budget.json` хранит базовые метрики; допуск +15%.

## Советник, цели и «сок» (3.10)

- `js/advisor.js` — `SF.advisor.next(state)` возвращает одну подсказку `{icon, text, kind}`;
  правила идут от блокеров колонизации к воде, постройкам, разведке и ходу. Чип
  `#advisorChip` над кнопкой хода, клик открывает нужную панель (`act()`), выключается
  в настройках (`advisor: false`).
- `js/goals.js` — три цели на планету из пула `POOL` (первая всегда `colony`, две другие
  детерминированно от `planetId`). Прогресс считается из состояния, `check()` начисляет
  награду один раз. HUD-чип `#hudGoalsBtn` → модалка `#goalsModal` (классы `sgoal-*`,
  не `goal-*`: `goal-row` уже занят панелью гекса).
- `js/juice.js` — `float/floatAt/income/flash/shake/vibrate/pulse`. Уважает
  `settings.motion === 'reduced'`. Слой `.juice-layer` с `pointer-events: none`.
  Доход за ход считается как дельта `res` до/после `SF.state.endTurn`.
- Графика: IBL (`PMREMGenerator` из canvas-градиента, `envMapIntensity` 0.3 —
  на r128 `scene.environmentIntensity` нет, поэтому раз в секунду обход сцены),
  погодный слой `buildWeather()` (снег/пыль/споры по температуре и радиации),
  bloom 0.24/0.5/0.9, ховер-кольцо `setHover()` из `main.js` (55 мс throttle,
  на тач не включается), `tileToScreen()` для всплывающих чисел.

## Ветераны, гарнизон, ангар и совет (3.13)

- **Звания** (`SF.RANKS`): опыт `unit.xp`, пороги 0/20/50/90 → «Ветеран/Гвардия/Легенда»
  (+1/+2/+3 атаки, +2/+5/+9 HP). `SF.state.rankOf(unit)`, `addXp(state, unit, n)` —
  при смене звания сразу растит статы и лечит. Опыт: +10 за юнита, +25 за колонию.
- **Трофеи** (`SF.TROPHY`): `grantTrophy(state, 'unit'|'colony')` — ресурсы в момент
  убийства/сноса, пишутся в лог. Вызывается внутри `attack()`.
- **Гарнизон**: способность `garrison` у боевых (`UNIT_ACTIONS`). Требует стоять в
  колонии, ход не тратит, ставит `unit.garrison = true`, `moves = 0`. Оборона колонии
  растёт на `garrisonCount(state) * SF.GARRISON.def` в набегах; гарнизон не получает
  ходы (`endTurn`), не попадает в `readyUnits`, панель после переключения остаётся открытой.
- **Контракт**: `SF.state.contractInfo/sellContract` — продажа юнита невраждебной
  фракции (relation ≥ 30) за `(metal+bio+sci)/12` 💎, отношения +6.
- **Орбитальный ангар** (`SF.ROSTER.cap = 4`): `sendToOrbit` требует космодром,
  хранит `{type, xp, hp}` в `galaxy.roster`; `deployRoster` вызывается в `startMission`
  и высаживает ветеранов у корабля (опыт сохраняется).
- **Массовая демобилизация**: `SF.game.retireAll()` — все боевые вне гарнизона,
  возвращает `{count, gain}`; кнопка «Свернуть армию» в блоке «АРМИЯ КОЛОНИИ»
  (`armyHtml` в ui.js, панель гекса колонии).
- **Галактический совет** (`js/council.js`, состояние в `galaxy.council`):
  репутация 50 на старте, задания (`makeTask`) с дедлайном 10 ходов каждые 6 ходов:
  поставка/стройка/зачистка/цели. Выполнение → кристаллы + репутация, провал →
  −8 репутации и санкции 6 ходов (`priceMul` ухудшает курс обмена в `tradeInfo`).
  Репутация < 22 после 15-го хода → флот совета бьёт колонию каждые 6 ходов;
  ≥ 75 → +1 💎 за ход. `onAttack` снимает репутацию за удар по нейтралу (−6)
  и по члену совета «Нова» (−14). Хук — в `endTurn` (4g), UI — чип `#hudCouncilBtn`
  и модалка `#councilModal`, на галактике — пилюли `#galaxyCouncil` и `#galaxyRoster`.
- Тест: `audit/v313.cjs` (41 проверка).

## Демобилизация, переподготовка и журнал (3.12)

- `SF.state.retireValue(state, unit)` — возврат: половина цены (`unitCost`, то есть с
  учётом скидок фракции), урезанная по остатку HP (`0.5 * max(0.35, hp/maxHp)`).
  `SF.state.retireUnit(state, unit)` — распускает юнит (`killUnit`), начисляет ресурсы,
  пишет строку в лог и инкремент `retired` в журнале.
- Способность `retire` («Демобилизовать») добавлена в `SF.ABILITIES` и выдаётся
  **всем** юнитам в `SF.state.unitAbilities` (в конец списка). Она не требует хода:
  в `abilityInfo` проверка `unit.moves <= 0` пропускает `retire`. В `costText`
  показывается предпросмотр возврата (`→ 45 ⛓ 15 🌿 20 🔬`).
- `SF.RETRAIN` (config.js): `from` — боевые (`trooper/mech/titan/drone/raider`),
  `targets` — специалисты (`worker/scout/engineer/medic`), `fee: 0.4` (доля цены цели).
  `SF.state.retrainTargets(state, unit)` отдаёт варианты с `off/why` (эпоха, ресурсы,
  уже действовал), `retrainUnit` меняет тип, ставит HP/atk цели, `moves = 0`.
  Эпоха считается от `devScore`, а не от `state.era` — тесты поднимают колонию, не поле.
- UI: блок «ПЕРЕПОДГОТОВКА» в панели юнита (`data-retrain` → `SF.game.retrain(type)`),
  демобилизация приходит обычной кнопкой `data-ability="retire"`. После демобилизации
  `game.unit = null`, панель закрывается, 3D пересобирается.
- Советник: правило «после победы» стоит **первым** в `SF.advisor.next` — иначе его
  перебивают советы про колонию и воду. `SF.state.planetCleared(state)` = все
  `state.factions` повержены. Клик по подсказке выбирает первого бойца.
- `js/campaign.js` — журнал экспедиции в `galaxy.journal[planetId]`
  (`name/goals/cleared/retired/turns`), значения только растут (`record` идемпотентен).
  Бонус к старту миссии: `1 + 0.01 * целей` (максимум +20%), применяется в
  `startMission` (`applyBonus`), множитель виден как `state.campaignMult`.
  Модалка `#journalModal` + кнопка `#btnJournal` на экране галактики.
- Тест: `audit/v312.cjs` (32 проверки) — возврат по HP, кнопка и предпросмотр,
  демобилизация без ходов, четыре варианта переподготовки, цена и статы, эпоха/ресурсы
  как блокеры, советник после победы, журнал и бонус, кнопка на экране галактики.

## Шейдерная погода и аудио-шины (3.11)

- `js/render3d.js` → `buildWeather()`: погода рисуется `THREE.ShaderMaterial` на
  `Points`. Статичные атрибуты `aSeed/aPhase/aScale`, в кадре пишутся только
  `uTime` и `uScale` — ни одна позиция не пересчитывается на процессоре.
  Каждая частица качается и мерцает сама (в 3.10 слой просто вращался целиком).
  Цвет/плотность по климату: ледяной (460, `0xe8f6ff`), токсичный/радиация
  (`0xb6ff7a`), водный (`0xcfe9ff`), прочие — пыль `0xd9c79a`.
  `userData.gpu = true` — по нему тесты и отладка находят слой.
- `js/audiobus.js` — один `AudioContext` на всю игру и три шины
  (`ui` / `sfx` / `music`) → мастер-гейн → мягкий лимитер (`DynamicsCompressor`)
  → `destination`. API: `SF.audiobus.bus(name)`, `setVolume`, `setMuted`,
  `duck(ms)` (музыка приседает под взрыв/победу), `apply(cfg)`, `effective(name)`
  (громкость без AudioContext — для `<audio>` и тестов), `volumes`, `debug`.
  Громкость пишется через `cancelScheduledValues(0)` + `gain.value = x`:
  `setTargetAtTime`/`setValueAtTime` на параметре со старой автоматизацией в
  Chromium иногда не применяются — ползунок «не работал».
- `js/gameplay.js` — `blip(..., channel)`; карта `CHANNELS` (click/pickup/upgrade →
  `ui`, остальное → `sfx`), `LOUD` дополнительно зовёт `duck()`. `audio.channelOf(name)`
  отдаёт шину звука для тестов. `ac()` берёт контекст из `SF.audiobus`.
- `js/music.js` — играет в `SF.audiobus.bus('music')`, контекст общий
  (`debug.sharedCtx`, `outputName`). При общей шине внутренний гейн музыки
  фиксируется на 0.9, иначе громкость умножалась бы дважды; для `<audio>`-трека
  берётся `SF.audiobus.effective('music')`.
- Настройки: ползунки «Общая громкость» (`master`) и «Интерфейс» (`ui`) рядом с
  «Эффекты»/«Музыка»; дефолты в `js/settings.js` (`master: 1, ui: 0.7`).
- Тест: `audit/v311.cjs` (21 проверка) — шейдер, отсутствие пересчёта позиций,
  климат, шины, маршрутизация звуков, duck, mute, ползунки.
- `audit/units.cjs`: ход юнита теперь кликает только по гексу, который виден
  камере и реально попадает в `pickTile` — иначе тест ловил гекс с обратной
  стороны шара и падал случайно.

## Тесты (Playwright)
```bash
cd /workspace && PYTHONPATH=/workspace/.pylib python3 - <<'EOF'
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium",
        args=["--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader","--no-sandbox"])
    pg = b.new_context(viewport={"width":412,"height":915}, is_mobile=True, has_touch=True).new_page()
    pg.on("pageerror", lambda e: print("ERR", e))
    pg.goto("http://localhost:8312/game.html"); pg.wait_for_timeout(3000)
    print(pg.evaluate("() => Object.keys(SF).join(',')"))
    b.close()
EOF
```

## Роли юнитов (не ломать)
- `SF.UNIT_ACTIONS` (config.js) — какие способности у каждого типа; `SF.ABILITIES` — их метаданные.
- `SF.state.unitAbilities(state, unit)` → кнопки с `off/why`; `SF.state.doAbility(state, unit, key)` — исполнение.
- `SF.game.useAbility(key)` — обёртка для UI (тост, эффекты, обновление тумана/3D).
- Панель: `SF.ui.showUnitPanel` — блоки `improve` / `attack` / `found` + общий список `data-ability`.
- «Основать поселение» только у `settler` — не возвращать универсальную кнопку всем типам.
- Турели: `tile.turret` → `SF.render3d.syncTurrets` (группа `turretGroup`) + защита в набегах (`endTurn`).
- Анимация: `userData.wheels` / `userData.rotors` / `userData.baseY` / `userData.face` в `render3d.tick`.

## Ключевые точки кода
- `js/config.js` — CONFIG, UNITS (с `era`/`faction`), BUILDINGS (с `era`), ERAS,
  PLAYER_FACTIONS, DIFFICULTY, PROMO, ROULETTE, COLONY_REWARD.
- `js/state.js` — `eraInfo`, `factionMods`, `diffOf`, `ecoMul`, `unitCost`,
  `unitAvailable`, `spawnAnomalies`, `roulettePick`, `applyRoulette`, `applyPromo`,
  `buildBuilding` (гейт эпохи), `spawnUnit` (эпоха + скидка фракции), `endTurn` (эпоха/админ).
- `js/gameplay.js` — `checkAnomaly` (рулетка при наступании), `applyPromo`,
  `chooseFaction`, `chooseDifficulty`.
- `js/ui.js` — `showRoulette`, `showPromo`, `showMenu`, `showHelp`,
  `showFactionPick`, `showEra`; эпоха-пилюля в `syncMission`.
- `js/render3d.js` — `syncRewards` (маркеры аномалий), модели юнитов.
- `game.html` — генерируется `build_single.py`, НЕ править вручную.

## Ловушки
- `log()` теперь терпит состояние без `state.log` (галактика) — не ломать.
- `SF.ui.syncMission` нельзя вызывать для состояния галактики (нет `state.planet`).
- `createMission(planetId, reserve, opts)` — фракция/сложность/админ передаются 3-м аргументом.
- APK грузит `game.html` из `filesDir`; обновление — `⚙ Меню → Обновить игру`
  (качает `https://r1aven15.github.io/stellar-frontier/game.html`).
- WebView требует `WebChromeClient`, иначе `confirm()`/`alert()` молчат.

### Камера и панорама (важно)
- `js/camera.js` `panPixels()`: оси экрана — вправо `(sin yaw, -cos yaw)`, «в глубину» `(cos yaw, sin yaw)`.
  Если перепутать cos/sin, свайп поедет по диагонали — это уже ловили.
- `limits()` даёт свободный ход `max(mapHalf*0.55, mapHalf - visible*0.5)`. Формула с `0.92`
  сжимала зону до ~2 юнитов: карта «прилипала» и на краю уезжала вбок.
- Инерция: `panVel = (worldDelta / dt) * 0.4`, cap 14, затухание `0.0008^dt`.

### Анимации моделей
- Маркеры на группе юнита: `ud.spinZ[]`, `ud.spinY[]`, `ud.pulse{mat,base,amp}`,
  `ud.flicker{mesh,dim}`, `ud.sway{obj,base,amp}`, `ud.leaves[]` — обрабатываются в `tick()`.
- Мигание панелей — умножение базового цвета (`color.copy(base).multiplyScalar(k)`),
  НЕ `setRGB`: иначе красный визор становится серым.
- Корабль: `makeShip(color, accent, withDrones)` + `animateShip(ship, seed)` (маяк, пламя, эскорт).

### 3D-кодек (`js/codex.js`)
- Модели берутся из `SF.render3d.builders` (`unit`, `improvement`, `ship`, `colony`) —
  не дублируем геометрию, атлас всегда совпадает с игрой.
- Миниатюры: отдельный `WebGLRenderer` 210×210 с `preserveDrawingBuffer`, один кадр
  на модель + `toDataURL`. Генерим порциями по 3 за кадр (иначе фриз на телефоне).
- Предпросмотр: второй рендерер на `<canvas id="codexCanvas">` с rAF-циклом;
  при закрытии оба контекста диспозим (`dispose` + `forceContextLoss`).
- Свет: `studioScene()` — ambient 0.3 + key 1.0 + rim + лаймовый fill, ACES-тонмаппинг
  и градиентный `scene.environment`. Без env-карты металл выглядит «пластилином».
- `frame()` кадрирует модель по bbox; `tight` больше — модель мельче (предпросмотр 1.52).
- Esc закрывает атлас, Space не заканчивает ход, пока атлас открыт (см. `ui.js`).

### Движение, радиус застройки, ИИ
- `SF.state.reachableTiles` — BFS по оставшимся ходам; на гекс с чужим юнитом не встаём.
- `clickTile`: порядок — атака → движение → корабль → выбор своего юнита → панель гекса.
- `SF.render3d.setMoveRange(state, unit, buildSet)` — заливка + кромка, цвет по дистанции,
  пульсация в `tick`. `buildSet` — `SF.state.buildableZone(state)` (жёлтая зона).
- `SF.game.nextReadyUnit()` / `readyUnits()` + кнопка `#btnNextUnit` + Tab; счётчик в `syncNextUnit`.
- Маркер готовности: октаэдр-ребёнок меша юнита, высота считается по `Box3` модели
  (иначе маркер тонет в голове юнита).
- Радиус: `SF.state.colonyRadius` (2 + эпоха), проверка в `buildImprovement`,
  инженер строит вне радиуса (`improve.remote`).
- ИИ: `SF.ai.planActions` возвращает до 4 действий, `apply` умеет `raider`, `raidMove`,
  `raidColony`, `raidUnit`, `improve`; `economyTick` растит `f.aggro`, объявляет вражду
  (с учётом `f.truceTurn` после дипломатии) и сбрасывает ходы рейдеров.

### Настройки, очередь ходов, тревога
- `js/settings.js` — `SF.settings` (localStorage `stellar_frontier_settings_v1`):
  `quality` auto|high|medium|low, `brightness` (toneMappingExposure), `contrast` (CSS filter канваса),
  `sfx`, `music`, `muted`. `apply()` дёргает `SF.render3d.setQuality/setBrightness/setContrast`
  и `SF.game.audio.applySettings`. `wipeProgress()` удаляет все ключи `stellar*`, кроме настроек.
- Рендер: `applyQuality()` переключает pixelRatio, тени (2048/1024/выкл), composer (bloom).
  `adaptQuality` в авто-режиме деградирует сам, в ручном — молчит.
- Звук: `sfx.vol/muted` множитель в `blip`, музыка — `MUSIC_CHORDS` + `setInterval` 7.2 с.
- Бейджи очереди: `orderTexture(n)` (canvas 64×64) → `THREE.Sprite` в `syncPlayerUnits`,
  порядок = юниты с `moves>0` по `id` (тот же, что в `SF.game.readyUnits()`).
- Тревога: `endTurn` ставит `u.threat` юнитам в 4 гексах, `SF.ui.raidAlert(state, list)`,
  кнопка «показать» → `SF.render3d.focusTile`. Кольцо под рейдером — `userData.threatRing`.
- HUD: подписи кнопок скрываются при ширине ≤1550px, иначе 8 кнопок не влезают.

### Сферическая карта и темы планет
- `js/hex.js`: `planePos()` — плоские координаты, `project(x,z)` — проекция на сферу
  радиуса `CONFIG.DOME_R` (центр карты — полюс), `worldPos()` возвращает уже изогнутые x/y/z,
  `domeY(col,row)` — просадка по вертикали. Логика/AI работают с col/row, изгиб их не касается.
- `js/render3d.js`: `writeTileVerts()` — единственное место сборки 19 вершин тайла (с изгибом),
  используется в `buildTerrain`, `refreshTile`, `refreshAll`. Вода собирается так же.
  `tileBaseY()` — локальная высота, `tileTopY()` = локальная + `domeY` (объекты ставятся по ней).
- Темы: `SF.PLANETS[i].sky` (bg, fog/dens, sun/sunI, hemi*, rim/rimI, glow, particle, pColor/pSize/pSpeed).
  `applyPlanetTheme(state)` вызывается в `buildScene`, `showGalaxy` возвращает `applyTheme(null)`.
- `buildNebula()` — сфера r=420 с canvas-текстурой (градиент + пятна + звёзды), пересобирается
  при смене планеты (`nebulaKey`); `buildAtmoHalo()` — аддитивное кольцо по кромке планеты;
  `buildAtmosphere()` — оболочка-свечение; `sunGlow`/`skyPlanet`/`skyMoon` — панорама.
- Камера: far-плоскость 900, иначе небула и звёзды обрезаются.

## Глобус (v3.0) — не ломать

- `js/hex.js`: геодезический шар из икосаэдра, `CONFIG.GLOBE_SUB = 2` → `GLOBE.N = 162`.
  `col` = индекс вершины, `row` всегда `0`; `CONFIG.COLS = GLOBE.N`, `CONFIG.ROWS = 1`.
  Соседи и расстояния — по графу рёбер (`neighbors`, `distance`), плоских формул куба больше нет.
- Экспорт: `worldPos(col,row)` (точка на сфере), `globeCenter(col)` (единичная нормаль),
  `globeCorners(col)` (углы в касательной плоскости), `planePos`, `domeY`, `isGlobe()`.
- `render3d.js`: `tileBaseY`/`tileTopY` — высота над поверхностью, `writeTileVerts` проецирует
  вершины на сферу, `tilePoint(col,h)` — точка на радиусе `R+h`, `placeOnTile(obj,tile,h)` ставит
  объект и разворачивает его по нормали (`quaternion.setFromUnitVectors(UP, normal)`).
  Все юниты/корабли/колонии/турели/улучшения/награды/частицы идут через эти хелперы.
- `camera.js`: режимы `globe` (камера вокруг шара, панорама по касательной, `focusOn(x,y,z)`)
  и `space` (экран галактики, старые плоские границы). `setMode()` вызывается из `showGalaxy`/`showMission`.
- `js/orbit.js`: экран `#screen-orbit` (своя сцена + рендерер), открывается из `flight.js` после
  прибытия, «Высадиться» → `SF.game.landFromFlight`. Текстура планеты — value-noise по палитре мира.
- Сейв: `v: 3`; сейв с другим числом тайлов отбрасывается (плоская карта ↔ глобус несовместимы).

## Прозрачная карта: настоящая причина (v3.1)

- Симптом был «видно насквозь на другую сторону Земли». Материал и opacity тут не виноваты:
  индексы тайловой сетки задают обход вершин «как для плоской карты», и на шаре половина
  граней получается вывернутой. `THREE.FrontSide` такие грани отбраковывает → верх гекса = дыра.
- Лечение: `fixWinding(geo)` в `js/render3d.js` — идёт по индексам треугольников и меняет
  порядок двух вершин, если нормаль смотрит к центру шара. Вызывается для `terrainGeo` и
  `waterGeo` ДО `computeVertexNormals()`.
- Диагностика: `material.side = DoubleSide` на время — если карта «загорается», дело в обходе.
- Плотное ядро `crustCore` (сфера `R-0.06`, цвет `0x27313f`) страхует щели между плитами.
- Туман: `FOG_COLOR = 0x8397b0` (облачная дымка), `fogValue()` даёт 0 / ~0.26 / ~0.82.
  Тёмный туман выглядел «дырами в космос», поэтому он светлый.

## Экран орбиты: выбор точки высадки (v3.1)

- `SF.orbit.open(planetId, cargo, opts)`; в HUD `#orbPickInfo` + кнопка «Высадиться здесь».
- `buildMarkers()` — 6 площадок по видимой стороне (полярный угол 24–47° от +Z, шаг 60°),
  высота берётся тем же `noiseSampler(def.id + '|h')`, что и текстура; океанские площадки
  сдвигаются к ближайшей суше. `autoPick()` выбирает самую центральную площадку на суше.
- Тап/клик: `pickAt()` проецирует маркеры в экран и берёт ближайший в радиусе 70px
  (drag от 8px считается вращением, не выбором).
- Выбор уходит в игру как `opts.startDir` → `createMission` → `startColNear(tiles, dir)`
  (ближайший проходимый гекс по скалярному произведению) → `state.ship.col`.
- Ночная сторона: `cityTexture()` (огни городов) в `emissiveMap` + патч `onBeforeCompile`,
  который гасит `totalEmissiveRadiance` по `smoothstep(0.25, -0.2, dot(vNormal, uSun))`.
  `uSun` — направление света в пространстве камеры, обновляется в цикле.
- Капсула спуска: `spawnCapsule()` — цилиндр + аддитивное свечение, летит от `dir*2.3` к `dir*1.04`.
- Кадрирование: `fitDistance()` считает дистанцию, при которой шар влезает и по высоте, и по
  ширине (на портретном телефоне старый фикс. зум обрезал планету). `view.minZoom = fitZ*0.92`.

## Ловушка CSS: экран не получает клики

- `#ui > .screen { pointer-events: none; }` — нажатия проваливаются на канвас игры под экраном.
  Каждый новый полноэкранный экран должен явно вернуть себе ввод, например
  `#ui > .screen #orbitCanvas { pointer-events: auto; }`.
  Симптом: drag/тап «не работают», а `dispatchEvent(new PointerEvent(...))` в консоли работает.

## Камера глобуса (не ломать)

- В режиме `globe` камера **радиальная**: `camera.position = dir(yaw, pitch) * dist`, `lookAt(0,0,0)`.
  `pitch` — это **широта камеры**, а не наклон взгляда (клампится в ±78°).
- Точка под камерой всегда в центре экрана; отсюда `focusOn(x,y,z)` = `yaw = atan2(z, x)`, `pitch = asin(y)`.
- Протяжка пальцем/мышью — это вращение сферы (`panPixels` → `dst.yaw -= dx*ang`, `dst.pitch += dy*ang`),
  `ang = worldPerPixel(поверхность) / R`, то есть гекс едет ровно за пальцем при любом зуме.
- `setView(pitch, dist)` на глобусе меняет только `dist` (широту задаёт `focusOn`), иначе фокус сбивается.
- Инерция вращения — `spinVel` + затухание в `update()`; гасится в `stopInertia()`.
- Пинч = только зум; твист двумя пальцами крутит `yaw` лишь при почти неизменном расстоянии между пальцами
  (`|ratio-1| < 0.015`) — иначе пинч и поворот дерутся и планету «мотает».
- Свет: `followSun()` в рендер-лупе держит `sunLight` сбоку от камеры (0.92 рад + подъём 0.5).
  Иначе при вращении половина карты уезжает в ночь и гексы нечитаемы.

## Площадки высадки (сложность старта)

- `SF.SITE_TRAITS` (config.js): `plain/coast/hill/plateau/polar` → `{diff 1..3, res, energy, aggro, scan}`.
- Тип площадки в `js/orbit.js::assignTraits()` раздаётся **по ранжированию высот** (у каждого мира свой рельеф,
  абсолютные пороги давали «всё равнина»): самая высокая → plateau (или polar при `|lat| > 0.5`), 2-3 → hill,
  остальные → coast/plain. `autoPick()` по умолчанию берёт мягкий вариант (`diff <= 1`).
- `doLand()` кладёт `startTrait` в `pending.opts` → `startMission` → `createMission` (`opts.startTrait`).
- В миссии: `state.site`, `state.siteAggro` (множитель `diffOf().aiAggro` в рейдах), `state.scanBonus`
  (прибавка к радиусу обзора в `computeVisible`). Всё это сохраняется в сейве автоматически.

## Ориентация объектов на сфере (не ломать)

- Позицию и наклон объектов на глобусе задают ТОЛЬКО `placeOnTile()` и `tweenToTile()`:
  они пишут `obj.quaternion` из нормали гекса и дублируют её в `obj.userData.baseQuat`.
- Поворот «вокруг себя» (курс юнита, покачивание корабля) — только через `applyYaw(obj, yaw)`:
  `quaternion = baseQuat * yaw`. Писать `obj.rotation.y = ...` нельзя — three.js пересобирает
  кватернион из Эйлера и рушит наклон по нормали: юниты ложились плашмя и «исчезали»
  на краю диска (баг 3.2 → 3.3).
- Твин-анимация перелёта крутит именно `baseQuat` (`tw.q` → slerp в `baseQuat`), а не итоговый
  кватернион, иначе конфликт с `applyYaw`.
- Под каждым юнитом лежит `contactShadow()` — мягкое тёмное пятно (`userData.isHelper`),
  чтобы юнит читался на светлом песке и при низком качестве (без теней).

## Музыка (js/music.js)

- `SF.music` — свой AudioContext, шина: master gain → компрессор → выход + шина эха (0.42 с, fb 0.42).
- Треки: `ambient` (дрон 73.4 Гц ×2 пилы + суб, пэды Dm9–Bb–F–Am7 по 11.5 с, колокольчики,
  шум-«ветер» через полосовой фильтр), `synth` (старый пэд), `custom` (файл из IndexedDB → `<audio loop>`), `off`.
- Планировщик: `setInterval(250)` с опережением 2.2 с; ноты создаются только на будущее,
  ничего не «догоняется» задним числом. При `ctx.state !== 'running'` не планирует.
- Старт только после жеста: `pointerdown/touchstart/keydown` → `SF.music.resume()` (Android WebView).
- Настройки: `SF.settings.track` (localStorage) → `SF.game.audio.applySettings()` → `SF.music.apply()`.

## APK: кэш game.html (грабли)

- Приложение играет `filesDir/game.html`, скопированный из assets при первом запуске.
  Без проверки `lastModified < packageInfo.lastUpdateTime` оно навсегда остаётся на
  старой сборке, а сайт показывает новую → «в приложении баг, в браузере нет».
  `MainActivity.needsAssetRefresh()` перезаписывает файл после установки APK;
  обновление по сети ставит свежий mtime, чтобы его не затёрло.
- Ссылка «Скачать APK» в меню собирается как `StellarFrontier-<VERSION>.apk`,
  поэтому файл в репозитории надо называть ровно так (3.3 → `StellarFrontier-3.3.apk`),
  а не `StellarFrontier-3.3.0.apk`.

## Музыка и тапы (3.4)

- `SF.music` треки: `file` (music/ambient.mp3, по умолчанию) · `ambient` · `synth` ·
  `custom` (IndexedDB) · `off`. Файловому треку Web Audio не нужен, поэтому в
  `resume()`/`restart()`/`apply()` нельзя делать ранний `return` по `!ctx`:
  именно из-за этого музыка не стартовала с первого тапа. `applyGain()` обязан
  ставить `fileEl.volume` до проверки контекста.
- Тап по гексу: `onTap` получает точку НАЖАТИЯ (`drag.x/drag.y`), порог
  `maxD < 16px`, время не ограничено. Раньше было 7px по сумме смещений — на
  телефоне дрожание пальца 8-15px превращало любой тап в поворот планеты, и
  юнита нельзя было выбрать, оставался только «следующий юнит».
- За горизонтом скрывается только бейдж, не сам юнит. `makeUnitMesh` в
  try/catch: сломанная модель даёт `fallbackUnitMesh()`, а не пустую сцену.

## Пикинг по 3D-сцене (3.6, не ломать)

- `pickTile()` сначала пускает луч по объектам НАД рельефом — `unitGroup`, `colonyGroup`,
  `improveGroup`, `outpostGroup`, `turretGroup`, — и только потом по террейну.
  Раньше луч игнорировал модели и попадал в гекс ЗА юнитом: «кликаю по юниту —
  выбирается соседний», «в колонию не зайти».
- Каждый объект помечен гексом через `tagTile(obj, tile)` → `userData.pick = {col,row}`.
  Пикинг поднимается по `parent`, пока не найдёт метку (бейдж-спрайт тоже ведёт к юниту).
- `raycaster` в three.js игнорирует `visible` — поэтому в `pickTile` есть `shown(obj)`:
  объекты за туманом/за горизонтом не должны ловить клики.
- `facesCamera(point)` отбрасывает попадания на обратную сторону глобуса: у лимба луч
  проходит мимо шара и бьёт в гекс с другой стороны планеты.

## Юниты на сфере: база и покачивание (3.6, не ломать)

- У юнита хранятся `userData.basePos` (точка на поверхности) и `userData.baseDir` (нормаль).
- Покачивание — `position.copy(basePos).addScaledVector(baseDir, bob)`. НЕЛЬЗЯ писать
  `position.y = baseY + bob`: «высота» гекса — это смещение по нормали, а не мировой Y.
  Старый код прижимал юнитов к плоскости экватора — на высоких широтах они уходили
  ВНУТРЬ глобуса и пропадали из вида (главный баг «юниты исчезают»).
- `syncPlayerUnits` пропускает юнита с несуществующим гексом (`tileAt` → null),
  а не падает на `tileTopY(null)`: один битый юнит раньше оставлял остальных без мешей.

## Клик по своим юнитам (3.6)

- В `clickTile` правило «свой юнит под курсором → выбрать его» стоит ДО правила движения.
  Иначе клик по второму юниту превращался в попытку поехать на занятый гекс: тост
  «занято», выделение оставалось на старом юните, со стороны — «юниты прыгают».
- `Esc` снимает выделение (`SF.game.clearSelection()`), чтобы можно было посмотреть колонию,
  не отменяя выбор кликом по чужому гексу.

## Регрессия по юнитам

`node audit/units.cjs` — 9 проверок: юниты на поверхности, клик по модели выбирает юнита,
клик по второму переключает без «поездки», клик по колонии открывает панель с наймом,
ход на соседний гекс, после хода юнит снова на поверхности.

## Разведка планеты (3.7)

- `js/survey.js` — единственный источник правды о ресурсах планеты.
  `profile(def)` даёт множители добычи (metal/bio 0.6+res*0.1, sci от радиации),
  `tileWeights(def)` правит раскладку гексов (жилы ← редкие элементы, биом ← биомасса),
  `build(def)` — отчёт: атмосфера (давление, O₂/CO₂/N₂), флора/фауна, ресурсы,
  опасности, рекомендованная площадка. Всё детерминировано от id планеты.
- Покупка: `SF.survey.scan(galaxy, id)` — 2 💎, флаг в `galaxy.scans[id]`, сохраняется в сейве.
- UI: `SF.ui.surveyHtml(rep, {compact})` рисует отчёт; кнопка «Разведка» на карточке
  планеты в галактике и «Отправить зонд» на орбите.
- Экономика: `scaleYield()` в state.js умножает доход улучшений на `state.profile`
  и `tile.rich` (богатство залежи 0.82…1.18). Ключ `food` — это биомасса (`bio`).
  `mineYield()` масштабируется так же. НЕЛЬЗЯ менять формулу только в одном месте:
  панель и экономика читают `improveSpec`, отчёт — `profile`, они должны совпадать.

## Графика гексов (3.7)

- `writeTileColor`: центр гекса отдельно от кромки — кратер темнее (чаша),
  жила светлее (блеск), биом чуть насыщеннее.
- Берег: вода рядом с сушей получает пену (`COAST_FOAM`), суша рядом с водой — песок
  (`COAST_SAND`). Цвета — константы рядом с `FOG_COLOR`.

## Вода (3.8)

- `state.water` / `state.waterMax` — запас на планете. Предел: `SF.WATER.capBase` +
  10 за каждую водокачку (`SF.state.waterCap`).
- Приток в `endTurn` (блок 1c2): водокачка ×3, +1 если на планете есть океан,
  +1 за каждое поселение у воды, +1 за лёд под улучшением.
- Расход: ферма 1 💧, гидропоника 2 💧 (`SF.state.waterNeed`). Не хватило —
  `state.drought = true`, урожай ×0.5 (`SF.WATER.dryMul`), в журнал уходит предупреждение.
  Вода ≥ 5 после полива даёт +15% к росту населения.
- Действия: `melt` (экскаватор/инженер) — лёд → проталина, +8 💧; `green` (садовник)
  теперь стоит 3 💧 и без воды недоступен.
- HUD: `#hudWater` краснеет, когда запаса меньше суточного полива.

## Залежи и разведка (3.8)

- У ресурсных гексов `t.dep = {res, left, max}` (`makeDeposit` в state.js, база
  `DEPOSIT_BASE` × профиль планеты). Шахта, поселение и действие `mine` выкачивают
  запас; при `left <= 0` `mineYield()` возвращает null — доход прекращается.
- `t.seen` — залежь изучена. Ставится у стартовой площадки (радиус 2), под юнитами
  и поселениями в конце хода и сканированием разведчика (`scout`, радиус +1, +1 🔬
  за каждую новую залежь, максимум 3). В панели гекса неразведанная залежь
  показывается как «не разведана».

## Биржа и специализация (3.8)

- `js/trade.js`: `rate(state, from, to, 10)` — курс от профиля планеты
  (`1/profile`, избыток дешевле) со спредом 0.8. `exchange()` двигает ресурсы,
  вода участвует наравне. UI — `SF.ui.showTrade(state)`, кнопка «Биржа» в панели колонии.
- `SF.COLONY_SPECS` — промышленность/агросектор/научный центр; выбор один раз
  (`SF.state.setColonySpec`), множители входят в `ecoMul()`, поэтому влияют на всё:
  доход улучшений, поселения, панели. Разведка планеты рекомендует специализацию.

## Графика (3.8)

- `buildClouds()` — сфера над картой с процедурной canvas-текстурой, плывёт в `tick`;
  на качестве medium/low скрыта (`applyQuality`).
- `buildGlow()` — аддитивное свечение токсичных гексов (лава), дышит по времени.
- Вода в `tick` дополнительно пульсирует прозрачностью.

## Обучение (3.9)

- `js/tutorial.js` — восемь шагов: вступление → полёт → панель гекса → терраформирование →
  колония → водокачка → два хода → финал. Шаги идут по действиям, а не по кнопкам
  «Далее»: условие шага проверяется в `tick()` (его дёргает `syncMission` и таймер 350 мс).
- Шаг `terraform` динамический: `blockers()` смотрит, что мешает колонизации
  (атмосфера / температура / радиация), и подсвечивает нужную кнопку `[data-act="..."]`,
  а текст объясняет, сколько не хватает.
- Подсветка — `.tut-spot` с `box-shadow: 0 0 0 9999px` (дырка в затемнении). Слой
  `pointer-events: none`, тело карточки тоже, кликабельны только кнопки — обучение
  никогда не перехватывает клики по карте (на этом ломался audit/units.cjs).
- Автостарт: `maybeStart()` из `startMission`, только если `tutorialDone` не стоит и
  планета близка к пригодной (`atmo >= 2`, температура и радиация в норме). На Proxima
  обучение не навязывается.
- Флаг `tutorialDone` живёт в `SF.settings` (не в сейве), перезапуск — меню → «🎓 Обучение».
  За прохождение дают +2 💎. `SF.settings.get(key)` — новый геттер.

## Советник, цели и «сок» (3.10)

- `js/advisor.js` — `SF.advisor.next(state)` возвращает одну подсказку `{icon, text, kind}`;
  правила идут от блокеров колонизации к воде, постройкам, разведке и ходу. Чип
  `#advisorChip` над кнопкой хода, клик открывает нужную панель (`act()`), выключается
  в настройках (`advisor: false`).
- `js/goals.js` — три цели на планету из пула `POOL` (первая всегда `colony`, две другие
  детерминированно от `planetId`). Прогресс считается из состояния, `check()` начисляет
  награду один раз. HUD-чип `#hudGoalsBtn` → модалка `#goalsModal` (классы `sgoal-*`,
  не `goal-*`: `goal-row` уже занят панелью гекса).
- `js/juice.js` — `float/floatAt/income/flash/shake/vibrate/pulse`. Уважает
  `settings.motion === 'reduced'`. Слой `.juice-layer` с `pointer-events: none`.
  Доход за ход считается как дельта `res` до/после `SF.state.endTurn`.
- Графика: IBL (`PMREMGenerator` из canvas-градиента, `envMapIntensity` 0.3 —
  на r128 `scene.environmentIntensity` нет, поэтому раз в секунду обход сцены),
  погодный слой `buildWeather()` (снег/пыль/споры по температуре и радиации),
  bloom 0.24/0.5/0.9, ховер-кольцо `setHover()` из `main.js` (55 мс throttle,
  на тач не включается), `tileToScreen()` для всплывающих чисел.

## Тесты

- `node audit/v310.cjs` — 26 проверок советника, целей, «сока», ховера и IBL.
- `node audit/tutorial.cjs` — 20 проверок обучения (все шаги, пропуск, перезапуск,
  отказ на непригодной планете, прозрачность слоя для кликов).
- `node audit/survey.cjs` — 14 проверок разведки (отчёты, профиль, карта, доход, UI).
- `node audit/economy.cjs` — 21 проверка: вода (старт, приток, засуха, лёд, озеленение),
  залежи, разведчик, биржа, специализация, UI.
- `SF.game.state` теперь имеет сеттер: тестам нужно подменять состояние.
- Важно: карта — это полоса N×1, завёрнутая в шар (с 3.14 N = 642). Радиус-2 вокруг
  полюса даёт всего ~4 гекса, поэтому проверки на «сколько гексов открылось» держите мягкими.

## Большая планета и новое небо (3.14)

- `CONFIG.GLOBE_SUB = 3` → 642 гекса вместо 162: площадь ×4, обход по экватору ~40 гексов
  (было ~20). Матрица расстояний `SF.hex.GLOBE.dist` — 642² Int16 (~0.8 МБ), строится BFS
  один раз при загрузке; ход на большой карте стоит ~0.3 мс, перекраска всех гексов ~6 мс.
- Всё, что зависит от размера, считается от `SF.hex.GLOBE.R` (11.48 при SUB=3):
  `SF.camera.globeDist()` (стартовая дистанция = `CAM_DIST * R/5.76`), диапазон зума
  `distRange()` (1.45R…6.5R), позиция и границы теневой камеры солнца (`±1.15R`).
  Если добавляете объекты вокруг шара — масштабируйте от `R`, иначе они утонут.
- Панорама: `skyTexture(key, theme, opts)` в `render3d.js` рисует equirect-канвас из
  6–8 «секторов» (`skyZones`), у каждого свой оттенок, плотность звёзд и туманность.
  На стыках — светящаяся граница с маяками: при вращении карты видно, где кончается
  один фон и начинается другой. `opts.dim` гасит облака (нужно орбите), `opts.w` задаёт
  ширину (2048 на поверхности, 4096 на орбите).
- Дальние объекты на поверхности задаются в `sky.distant` планеты (цвет, размер, кольцо,
  луна, размер солнца), состав орбитального вида — в `orbit` (`moons[]`, `debris`,
  `station`, `sunSize/sunColor`). `SF.render3d.makeSky()` отдаёт ту же панораму экрану орбиты.
- Частицы: `dust` (своя скорость у каждой точки, дыхание по радиусу), `dustFar`
  (параллакс), метеоры (3 спрайта, вспышка раз в 6–16 с), погодный слой `weather`.
  Все точки рисуются через `softDot()` + `alphaTest`, **без** `AdditiveBlending`:
  на ANGLE/мобильном драйвере additive+map даёт чёрные квадраты вместо точек.
- Тесты: `node audit/v314.cjs` — 34 проверки (размер карты, камера/свет, секторы неба,
  частицы, производительность, орбита по типам планет, сейв с 642 гексами).
