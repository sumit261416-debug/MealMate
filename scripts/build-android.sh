#!/bin/bash
# Builds an Android app for Google Play (.aab) and for testing on a phone (.apk).
# Usage: scripts/build-android.sh mobile|partner
# Test app that talks to an API on this laptop (installs next to the store app, see scripts/app-variant.js):
#   APP_VARIANT=test EXPO_PUBLIC_API_URL=http://<laptop IP>:4000/v1 scripts/build-android.sh mobile
set -euo pipefail
cd "$(dirname "$0")/.."
app=${1:?Say which app: mobile or partner}
variant=${APP_VARIANT:-}
root=$PWD
key=$root/android-signing

export ANDROID_HOME=${ANDROID_HOME:-$HOME/Library/Android/sdk}
# React Native needs Java 21, which comes with Android Studio.
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"

# The first build creates the key that every later update must be signed with.
if [ ! -f "$key/upload-key.jks" ]; then
  mkdir -p "$key" && chmod 700 "$key"
  (umask 077; openssl rand -hex 24 | tr -d '\n' > "$key/password.txt")
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$key/upload-key.jks" -alias upload -keyalg RSA -keysize 4096 \
    -validity 10000 -dname "CN=MealMate" -storepass:file "$key/password.txt" -keypass:file "$key/password.txt"
fi

cd "apps/$app"
cp package.json "$key/package.json.before"
npx expo prebuild --platform android --clean --no-install
mv "$key/package.json.before" package.json # prebuild rewrites the start scripts

# Read by Gradle, so the password never appears in the command line.
export GRADLE_USER_HOME=${GRADLE_USER_HOME:-$HOME/.gradle}
cat >> android/gradle.properties <<PROPS

android.injected.signing.store.file=$key/upload-key.jks
android.injected.signing.store.password=$(cat "$key/password.txt")
android.injected.signing.key.alias=upload
android.injected.signing.key.password=$(cat "$key/password.txt")
PROPS

# A test app only needs the .apk: it never goes to Google Play.
tasks=(app:assembleRelease)
[ -z "$variant" ] && tasks=(app:bundleRelease "${tasks[@]}")
(cd android && NODE_ENV=production ./gradlew "${tasks[@]}")

version=$(node -p "require('./app.json').expo.version + '-' + require('./app.json').expo.android.versionCode")
out="$root/store/builds/mealmate-$app-$version${variant:+-$variant}"
mkdir -p "$root/store/builds"
[ -z "$variant" ] && cp android/app/build/outputs/bundle/release/app-release.aab "$out.aab"
cp android/app/build/outputs/apk/release/app-release.apk "$out.apk"
ls -lh "$out".*
