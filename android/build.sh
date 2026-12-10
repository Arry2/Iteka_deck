#!/usr/bin/env bash
# Builds Itekadeck.apk without Android Studio or Gradle.
#
# Needs (Ubuntu/Debian): sudo apt-get install android-sdk-platform-23 aapt dalvik-exchange apksigner zipalign openjdk-17-jdk-headless
# Signing: set KEYSTORE (path), KEYSTORE_PASS and KEY_ALIAS. Keep the keystore safe and
# private: every update must be signed with the same key, or phones refuse to update.
set -euo pipefail
cd "$(dirname "$0")"

VERSION_NAME="2.13.0"
VERSION_CODE="21300"
ANDROID_JAR="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
OUT="${OUT:-dist}"
: "${KEYSTORE:?Set KEYSTORE to your .jks file}"
: "${KEYSTORE_PASS:?Set KEYSTORE_PASS}"
KEY_ALIAS="${KEY_ALIAS:-itekadeck}"

rm -rf build && mkdir -p build/gen build/classes "$OUT"

# 1. Resources and manifest -> R.java + unsigned package
aapt package -f -m \
  -M AndroidManifest.xml -S res -A assets -I "$ANDROID_JAR" -J build/gen \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  -F build/unsigned.apk

# 2. Java -> classes -> Android bytecode (dex)
javac -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -encoding UTF-8 -Xlint:-options \
  -d build/classes $(find src build/gen -name '*.java')
dalvik-exchange --dex --min-sdk-version=24 --output=build/classes.dex build/classes

# 3. Add the code, align, sign
(cd build && aapt add -f unsigned.apk classes.dex >/dev/null)
zipalign -f -p 4 build/unsigned.apk build/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:KEYSTORE_PASS --key-pass env:KEYSTORE_PASS \
  --min-sdk-version 24 --out "$OUT/Itekadeck-$VERSION_NAME.apk" build/aligned.apk
apksigner verify --min-sdk-version 24 "$OUT/Itekadeck-$VERSION_NAME.apk"
echo "Built $OUT/Itekadeck-$VERSION_NAME.apk"
