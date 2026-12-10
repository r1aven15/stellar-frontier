#!/bin/bash
# Сборка APK Stellar Frontier без Gradle: java -> d8 -> aapt2 -> zipalign -> apksigner.
#
#   bash build_apk.sh [out.apk] [versionName] [versionCode]
#
# Что должно быть рядом со скриптом:
#   www/                 исходники игры (index.html, js/, vendor/, music/, build_single.py)
#   app/                 AndroidManifest.xml, res/, src/, assets/ (создаётся сам)
#   jdk/  (или JAVA_HOME)        JDK 17
#   sdk/  (или ANDROID_SDK_ROOT) Android SDK: platforms/android-34 + build-tools/34.0.0
#   stellar.keystore     ключ подписи (иначе соберётся отладочный — обновление поверх не встанет)
set -e

HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/StellarFrontier.apk}
VNAME=${2:-0.0}
VCODE=${3:-1}

APP=$HERE/app
WWW=$HERE/www
BUILD=$HERE/build
mkdir -p "$BUILD"

# ---------- JDK ----------
if [ -z "$JAVA_HOME" ] && [ -d "$HERE/jdk" ]; then
  export JAVA_HOME="$HERE/jdk"
fi
if [ -z "$JAVA_HOME" ]; then
  echo "ОШИБКА: не найден JDK. Поставьте JDK 17 или выполните bash setup.sh" >&2
  exit 1
fi

# ---------- Android SDK ----------
SDK=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HERE/sdk}}
BUILD_TOOLS=${BUILD_TOOLS:-$SDK/build-tools/34.0.0}
ANDROID_JAR=$SDK/platforms/android-34/android.jar
if [ ! -f "$ANDROID_JAR" ]; then
  echo "ОШИБКА: нет $ANDROID_JAR. Выполните bash setup.sh или укажите ANDROID_SDK_ROOT" >&2
  exit 1
fi
export PATH="$JAVA_HOME/bin:$BUILD_TOOLS:$SDK/platform-tools:$PATH"

echo "JDK:  $(java -version 2>&1 | head -1)"
echo "SDK:  $SDK"

# ---------- 1. одиночный game.html ----------
if [ -f "$WWW/build_single.py" ]; then
  python3 "$WWW/build_single.py"
fi
if [ ! -f "$WWW/game.html" ]; then
  echo "ОШИБКА: нет $WWW/game.html — не из чего собирать" >&2
  exit 1
fi

# ---------- 2. assets ----------
rm -rf "$BUILD/classes" "$BUILD/dex"
mkdir -p "$BUILD/classes" "$BUILD/dex" "$APP/assets/music"
cp "$WWW/game.html" "$APP/assets/game.html"
if [ -f "$WWW/music/ambient.mp3" ]; then
  cp "$WWW/music/ambient.mp3" "$APP/assets/music/ambient.mp3"
else
  echo "ВНИМАНИЕ: нет www/music/ambient.mp3 — APK соберётся без трека (игра уйдёт на процедурный эмбиент)" >&2
fi

# ---------- 3. java -> dex ----------
javac -nowarn -source 8 -target 8 -bootclasspath "$ANDROID_JAR" \
  -d "$BUILD/classes" "$APP"/src/com/stellar/frontier/*.java
d8 --lib "$ANDROID_JAR" --min-api 21 --output "$BUILD/dex" "$BUILD"/classes/com/stellar/frontier/*.class

# ---------- 4. манифест: версия = аргументы скрипта ----------
sed -i.bak "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VCODE\"/; s/android:versionName=\"[^\"]*\"/android:versionName=\"$VNAME\"/" \
  "$APP/AndroidManifest.xml" && rm -f "$APP/AndroidManifest.xml.bak"

# ---------- 5. ресурсы + манифест + assets ----------
aapt2 compile --dir "$APP/res" -o "$BUILD/res.zip"
aapt2 link -o "$BUILD/base.apk" -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" -A "$APP/assets" "$BUILD/res.zip" \
  --min-sdk-version 21 --target-sdk-version 34 --version-code "$VCODE" --version-name "$VNAME"

python3 - "$BUILD" <<'PY'
import zipfile, shutil, sys, os
b = sys.argv[1]
shutil.copy(os.path.join(b, 'base.apk'), os.path.join(b, 'unsigned.apk'))
with zipfile.ZipFile(os.path.join(b, 'unsigned.apk'), 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(os.path.join(b, 'dex', 'classes.dex'), 'classes.dex')
PY

zipalign -f 4 "$BUILD/unsigned.apk" "$BUILD/aligned.apk"

# ---------- 6. подпись ----------
KEYSTORE=${KEYSTORE:-$HERE/stellar.keystore}
KS_PASS=${KS_PASS:-stellar123}
KEY_ALIAS=${KEY_ALIAS:-stellar}
KEY_PASS=${KEY_PASS:-stellar123}

if [ ! -f "$KEYSTORE" ]; then
  KEYSTORE=$HERE/debug.keystore
  KS_PASS=android; KEY_ALIAS=androiddebugkey; KEY_PASS=android
  if [ ! -f "$KEYSTORE" ]; then
    echo "Ключ подписи не найден — генерирую отладочный (только для тестов)." >&2
    keytool -genkeypair -v -keystore "$KEYSTORE" -storepass "$KS_PASS" -keypass "$KEY_PASS" \
      -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=Stellar Frontier Debug, O=Debug, C=RU" >/dev/null 2>&1
  fi
fi

apksigner sign --ks "$KEYSTORE" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KEY_PASS" \
  --ks-key-alias "$KEY_ALIAS" --out "$OUT" "$BUILD/aligned.apk"

echo "APK: $OUT ($(du -h "$OUT" | cut -f1))"
"$BUILD_TOOLS/aapt2" dump badging "$OUT" 2>/dev/null | head -1
