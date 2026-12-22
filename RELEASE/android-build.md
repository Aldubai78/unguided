# Android Release APK Build

**When to use:** Rebuild the release APK for distribution.
**Output:** `android/app/build/outputs/apk/release/app-arm64-v8a-release.apk` — ABI-suffixed: `-PreactNativeArchitectures=arm64-v8a` makes Gradle emit `app-<abi>-release.apk`. Do NOT assume the old `app-release.apk` name; `ls` the dir (audit 2026-12-17: actual output is `app-arm64-v8a-release.apk`, 34.8 MB).

## Quick Build

```bash
cd ~/.openclaw/workspace/projects/unguided/app
npm run apk
```

`package.json` script:
```json
"apk": "cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a"
```

**Result:** ~30 MB APK, arm64-v8a only (Samsung S24 and most modern Android phones).

## Verify the APK

```bash
# Size (should be ~30 MB, not 92 MB)
ls -lh android/app/build/outputs/apk/release/app-arm64-v8a-release.apk

# ABI check (should show ONLY lib/arm64-v8a/)
unzip -l android/app/build/outputs/apk/release/app-arm64-v8a-release.apk | grep -oP 'lib/[^/]+' | sort -u
```

If you see `lib/armeabi-v7a/`, `lib/x86/`, or `lib/x86_64/` — the build wasn't
arm64-only. Re-run with the `-PreactNativeArchitectures=arm64-v8a` flag.

## Deploy to The Storm (8001 download page)

> **Full release procedure + version files + pitfalls: see `android-apk-release.md`** (this folder).

The Storm static dir is on the **NAS** at `/volume1/Servers/the-storm/static/app/`
(bind-mounted into the `storm` Docker container; served on :8001).

**Deploy path (audit-verified 2026-12-17): the CIFS mount at `~/NAS/`** (= `/volume1/Servers/the-storm/`).
`scp`/`sftp` are broken on this NAS, and the **ssh deploy key is DEAD** (Permission denied —
do NOT regenerate or repair it without Allen).

```bash
DEST=~/NAS/servers/the-storm/static/app
APK=android/app/build/outputs/apk/release/app-arm64-v8a-release.apk
set -e
# back up both live APKs first
cp $DEST/unguided-android-latest.apk $DEST/unguided-android-latest.apk.bak-pre-$(date +%Y%m%d)
cp $DEST/unguided-android.apk $DEST/unguided-android.apk.bak-pre-$(date +%Y%m%d)
# deploy (latest + generic + version file)
cp $APK $DEST/unguided-android-latest.apk
cp $APK $DEST/unguided-android.apk
printf '1.1.3' > $DEST/androidversion.txt   # whatever this build's versionName is
# VERIFY END-TO-END over the served URL (host per NETWORK-INFO.md / prior log entries):
TMP_SERVED=$(mktemp)
trap 'rm -f "$TMP_SERVED"' EXIT
curl --fail --silent --show-error "http://<storm-host>:8001/static/app/unguided-android-latest.apk" -o "$TMP_SERVED"
sha256sum "$TMP_SERVED" $APK   # must MATCH before calling it shipped
```

`the-storm/templates/welcome.html` already points at `/static/app/unguided-android.apk`
(30 MB, arm64) — no HTML edit needed for rebuilds; it reads the version from `androidversion.txt`.
The old 92 MB `unguided.apk` was removed from static/ and moved to `shipped/old_releases/`.

## Copy to shipped/

```bash
cp android/app/build/outputs/apk/release/app-arm64-v8a-release.apk \
   ~/.openclaw/workspace/projects/unguided/shipped/unguided-android.apk
```

## Clean Reinstall (if node_modules is corrupted)

If the build fails with AGP/Kotlin/Gradle version mismatches, do a full clean:

```bash
cd ~/.openclaw/workspace/projects/unguided/app
rm -rf node_modules
npm ci
npx expo install --fix
npx expo prebuild --platform android --clean
# Recreate local.properties (prebuild wipes it)
echo "sdk.dir=/home/allen/Android/Sdk" > android/local.properties
npm run apk
```

**Why:** `expo prebuild --clean` regenerates the native Android project with the
correct AGP/Gradle/Kotlin versions for the installed Expo SDK. This is the clean path.
Do NOT patch `node_modules/react-native/gradle/libs.versions.toml` or
`node_modules/@react-native/gradle-plugin/` to fix version mismatches — that's a
rabbit hole (see lesson below).

## ⚠️ Don't Use `abiFilters` in build.gradle

Adding `abiFilters 'arm64-v8a'` to `android/app/build.gradle` triggers an AGP version
check that conflicts with the Expo SDK's pinned AGP/Gradle/Kotlin versions. The
`-PreactNativeArchitectures=arm64-v8a` CLI flag is the correct approach — it sets
`reactNativeArchitectures` in `gradle.properties` for the build only, no source edits.

## ⚠️ `local.properties` Is Wiped by `prebuild --clean`

After `expo prebuild --platform android --clean`, recreate it:

```bash
echo "sdk.dir=/home/allen/Android/Sdk" > android/local.properties
```

Without it, the build fails with "SDK location not found."

## Shipped Artifacts

| File | What |
|------|------|
| `shipped/unguided-android.apk` | Current release APK (~35 MB, arm64) |
| iOS distribution | TestFlight since v1.1.2 (2026-12-17) — the old `unguided-ios-xcode-*.zip` Mac-build zips are legacy (see `ios-testflight.md`) |
| `shipped/old_releases/` | Superseded artifacts (92 MB 4-ABI APK, older iOS zips) |
| `the-storm/static/app/unguided-android.apk` | Live download (8001 welcome page) |
