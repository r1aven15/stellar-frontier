#!/bin/bash
# Один раз скачивает JDK 17 и Android SDK (platforms/android-34 + build-tools/34.0.0).
# Linux x86_64 / macOS (для macOS поменяйте ссылку JDK на mac-сборку Temurin).
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
cd "$HERE"

# 1. JDK 17 (Temurin)
if [ ! -d jdk ]; then
  echo "== качаю JDK 17 =="
  curl -L -o jdk.tar.gz "https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.13%2B11/OpenJDK17U-jdk_x64_linux_hotspot_17.0.13_11.tar.gz"
  tar xzf jdk.tar.gz
  mv jdk-17* jdk
  rm jdk.tar.gz
fi
export JAVA_HOME="$HERE/jdk"
export PATH="$JAVA_HOME/bin:$PATH"
java -version

# 2. cmdline-tools
if [ ! -d sdk/cmdline-tools/latest ]; then
  echo "== качаю Android command-line tools =="
  curl -L -o cmdline.zip "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip"
  mkdir -p sdk/cmdline-tools
  unzip -q cmdline.zip -d sdk/cmdline-tools
  mv sdk/cmdline-tools/cmdline-tools sdk/cmdline-tools/latest
  rm cmdline.zip
fi
export ANDROID_SDK_ROOT="$HERE/sdk"
export PATH="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$PATH"

# 3. пакеты SDK
yes | sdkmanager --sdk_root="$ANDROID_SDK_ROOT" --licenses > /dev/null 2>&1 || true
sdkmanager --sdk_root="$ANDROID_SDK_ROOT" "platform-tools" "platforms;android-34" "build-tools;34.0.0"

echo "Готово. Дальше: bash build_apk.sh StellarFrontier.apk 3.4.0 34"
