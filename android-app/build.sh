#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK_DIR="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="${SDK_DIR}/build-tools/35.0.0"
ANDROID_JAR="${SDK_DIR}/platforms/android-35/android.jar"

BUILD_DIR="${SCRIPT_DIR}/build"
DIST_DIR="${SCRIPT_DIR}/dist"
KEYSTORE="${HOME}/.android/rameshwari-release.keystore"
KEY_ALIAS="rameshwari"
KEY_PASS="${RF_KEYSTORE_PASS:-rameshwari123}"

rm -rf "${BUILD_DIR}" "${DIST_DIR}"
mkdir -p "${BUILD_DIR}/compiled" "${BUILD_DIR}/gen" "${BUILD_DIR}/classes" "${BUILD_DIR}/dex" "${DIST_DIR}"

echo "1) Compiling Android resources with aapt2..."
"${BUILD_TOOLS}/aapt2" compile --dir "${SCRIPT_DIR}/res" -o "${BUILD_DIR}/compiled/res.zip"

echo "2) Linking resources and generating R.java..."
"${BUILD_TOOLS}/aapt2" link \
  -o "${BUILD_DIR}/base.apk" \
  -I "${ANDROID_JAR}" \
  --manifest "${SCRIPT_DIR}/AndroidManifest.xml" \
  --java "${BUILD_DIR}/gen" \
  --auto-add-overlay \
  "${BUILD_DIR}/compiled/res.zip"

echo "3) Compiling Java sources with javac (Java 11 bytecode)..."
javac --release 11 -cp "${ANDROID_JAR}" -d "${BUILD_DIR}/classes" \
  "${BUILD_DIR}/gen/com/rameshwarifinanciers/lendinghub/R.java" \
  "${SCRIPT_DIR}/src/com/rameshwarifinanciers/lendinghub/MainActivity.java"

echo "4) Converting bytecode to classes.dex with d8..."
find "${BUILD_DIR}/classes" -name '*.class' -print0 | xargs -0 "${BUILD_TOOLS}/d8" \
  --lib "${ANDROID_JAR}" --min-api 24 --output "${BUILD_DIR}/dex"

echo "5) Adding classes.dex into APK..."
cp "${BUILD_DIR}/base.apk" "${BUILD_DIR}/unsigned.apk"
(cd "${BUILD_DIR}/dex" && zip -q -j "${BUILD_DIR}/unsigned.apk" classes.dex)

echo "6) Aligning APK with zipalign..."
"${BUILD_TOOLS}/zipalign" -f -p 4 "${BUILD_DIR}/unsigned.apk" "${BUILD_DIR}/aligned.apk"

echo "7) Signing APK with apksigner..."
if [ ! -f "${KEYSTORE}" ]; then
  keytool -genkeypair -noprompt \
    -keystore "${KEYSTORE}" \
    -alias "${KEY_ALIAS}" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "${KEY_PASS}" -keypass "${KEY_PASS}" \
    -dname "CN=Rameshwari Financiers, OU=Lending, O=Rameshwari Financiers, C=IN"
fi

OUT_APK="${DIST_DIR}/RameshwariFinanciers.apk"
"${BUILD_TOOLS}/apksigner" sign \
  --ks "${KEYSTORE}" \
  --ks-key-alias "${KEY_ALIAS}" \
  --ks-pass "pass:${KEY_PASS}" \
  --key-pass "pass:${KEY_PASS}" \
  --out "${OUT_APK}" \
  "${BUILD_DIR}/aligned.apk"

echo "8) Verifying signed APK..."
"${BUILD_TOOLS}/apksigner" verify --verbose "${OUT_APK}" | head -n 12
ls -lh "${OUT_APK}"
