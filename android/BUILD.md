# Сборка APK Stellar Frontier

Внутри — всё, что нужно, чтобы собрать APK на своей машине: исходники игры,
Android-обёртка (WebView), скрипты сборки и подписи. Gradle и Android Studio
не нужны: сборка идёт напрямую `javac → d8 → aapt2 → zipalign → apksigner`.

## Что в архиве

```
build_apk.sh            сборка APK (главный скрипт)
setup.sh                один раз качает JDK 17 + Android SDK
BUILD.md                этот файл
www/                    игра: index.html, styles.css, js/, vendor/, music/
www/build_single.py     склеивает всё в один game.html (его и грузит приложение)
www/music/ambient.mp3   музыкальный трек (4 мин, 96 kbps)
app/AndroidManifest.xml манифест (package, версии, активности)
app/src/com/stellar/frontier/MainActivity.java   WebView + копирование ассетов
app/res/mipmap-*/ic_launcher.png                 иконки
```

## Что нужно установить

| Что | Версия | Зачем |
|---|---|---|
| JDK | 17 | `javac`, `keytool` |
| Android SDK | platforms;android-34 + build-tools;34.0.0 | `aapt2`, `d8`, `zipalign`, `apksigner` |
| Python | 3.8+ | `build_single.py` |

`setup.sh` скачивает JDK и SDK сам (Linux x86_64, ~800 МБ).

## Быстрый старт

```bash
unzip StellarFrontier-3.4-build.zip -d sf && cd sf
bash setup.sh                       # один раз: JDK + SDK
bash build_apk.sh StellarFrontier-3.4.apk 3.4.0 34
```

Аргументы: `build_apk.sh <файл.apk> <versionName> <versionCode>`.

Если JDK и SDK уже стоят системно:

```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk
export ANDROID_SDK_ROOT=$HOME/Android/Sdk
bash build_apk.sh StellarFrontier-3.4.apk 3.4.0 34
```

На Windows проще всего через WSL (Ubuntu): те же команды.

## Что делает build_apk.sh

1. `python3 www/build_single.py` → собирает `www/game.html` (CSS + JS + three.js в одном файле).
2. Копирует `game.html` и `music/ambient.mp3` в `app/assets/`.
3. `javac` компилирует `MainActivity.java` под `android.jar`, `d8` делает `classes.dex`.
4. `aapt2` собирает ресурсы и упаковывает `base.apk` (манифест + res + assets).
5. `zipalign` выравнивает, `apksigner` подписывает.
6. Печатает имя файла и `versionCode/versionName` из готового APK.

## Версии

- `www/js/ui.js` → `const VERSION = '3.4'` — версия в меню игры и в подвале настроек.
- `versionName` / `versionCode` задаются аргументами скрипта и попадают в манифест.
- Кнопка «Скачать APK» на сайте берёт имя файла из `www/js/ui.js`:
  `const APK_FILE = 'StellarFrontier-3.4.apk';` — если переименовываете APK,
  поправьте эту строку и положите файл в корень репозитория.

Правило: `versionCode` только растёт (34 → 35 → 36…), иначе Android не даст
поставить обновление поверх.

## Подпись (важно)

- Ключ подписи — `stellar.keystore`, alias `stellar`. **Он в архив не входит**:
  кто владеет ключом, тот может выпустить «обновление», которое телефон
  поставит поверх настоящей игры.
- Без ключа скрипт сгенерирует `debug.keystore` и подпишет им. Такой APK
  ставится только начисто: поверх установленной игры он не встанет
  (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`), и прогресс придётся сохранить вручную.
- Ключ потерян → новая подпись → старую версию надо удалить перед установкой.

## Проверить готовый APK

```bash
$ANDROID_SDK_ROOT/build-tools/34.0.0/aapt2 dump badging StellarFrontier-3.4.apk | head -3
unzip -l StellarFrontier-3.4.apk | grep -E "game.html|ambient.mp3|classes.dex"
apksigner verify --print-certs StellarFrontier-3.4.apk
```

В APK должны быть `assets/game.html`, `assets/music/ambient.mp3`, `classes.dex`.

## Только веб-версия, без APK

```bash
python3 www/build_single.py     # получится www/game.html — открывается двойным кликом
```

`game.html` работает и без `music/ambient.mp3`: если файла рядом нет, игра сама
включает процедурный эмбиент.

## Частые ошибки

| Симптом | Причина / решение |
|---|---|
| `ОШИБКА: не найден JDK` | нет `jdk/` рядом и не задан `JAVA_HOME` |
| `нет .../platforms/android-34/android.jar` | не выполнен `setup.sh` или неверный `ANDROID_SDK_ROOT` |
| `aapt2: command not found` | нет `build-tools/34.0.0`, задайте `BUILD_TOOLS=/путь/build-tools/34.0.0` |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | APK подписан другим ключом — удалите старую версию |
| Приложение показывает старую игру | приложение играет копию из `filesDir`; она обновляется при установке нового APK (см. `MainActivity.needsAssetRefresh`) |
| Музыки нет, в настройках «Space Ambient» | в APK не попал `assets/music/ambient.mp3` — проверьте `unzip -l` |
