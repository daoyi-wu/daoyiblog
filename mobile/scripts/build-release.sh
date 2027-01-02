#!/usr/bin/env bash
# 一键构建 Android 发布 APK。
# 用法：bash scripts/build-release.sh
# 产物：release/DaoYiBlog-<versionName>.apk
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export JAVA_HOME="${JAVA_HOME_ANDROID:-D://software-data//jdk21//jdk-21}"
export ANDROID_HOME="${ANDROID_HOME:-D://softwares//android-sdk}"
export GRADLE_USER_HOME="${GRADLE_USER_HOME:-D://software-data//gradle}"
GRADLE="/d/softwares/gradle/gradle-9.8.2/bin/gradle"
export PATH="/d/softwares/node24/node-v24.22.3-win-x64:$PATH"
unset NODE_OPTIONS || true

VERSION="$(grep -oE 'versionName "[^"]+"' "$ROOT/android/app/build.gradle" | head -1 | sed -E 's/versionName "([^"]+)"/\1/')"

cd "$ROOT"
npx cap sync android
cd android
"$GRADLE" assembleRelease --console=plain --no-daemon

mkdir -p "$ROOT/release"
cp app/build/outputs/apk/release/app-release.apk "$ROOT/release/DaoYiBlog-$VERSION.apk"
echo "APK: $ROOT/release/DaoYiBlog-$VERSION.apk"
