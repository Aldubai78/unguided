# Unguided — Build & Release (Doug's standing doc)

> **Read this first** for any build, version bump, or NAS/The-Storm ship.
> Covers: what the project is, how to build, the exact release procedure,
> where files go, and the hard-won pitfalls. Keep it in sync when anything changes.
> Log every ship in `shipped/release-log.md` (with time, GST).

## 0. What this project is (don't re-discover it)
- **Unguided** = an OpenGym / CrossFit app, **Expo + React Native** (NOT Flutter — there is **no `pubspec.yaml`**; the RN/Expo stack is `app.json`, `package.json`, `node_modules`, `assets/`, `screens/`, `components/`).
- Repo: `/home/allen/.openclaw/workspace/projects/unguided/` (git root). The RN/Expo app itself lives in **`app/`**.
- `package.json` (in `app/`) scripts: `start` (expo), `android`/`ios` (run:android/ios = dev with native rebuild), **`apk`** (release build), `web`.
- Android package `com.aldubai.opengym`. GitHub: `github.com/Aldubai78/unguided` (public). **Pushing needs Allen's explicit "push".**
- Related: `app/ANDROID-BUILD.md` (build details), `app/README-IOS-BUILD.md` (iOS), `app/EXPO-GO-IOS.md`, `shipped/release-log.md` (ship history + workflow).

## 1. Build (Android, release, arm64-only)
```bash
cd /home/allen/.openclaw/workspace/projects/unguided/app
npm run apk          # = cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```
- Output: `app/android/app/build/outputs/apk/release/app-release.apk`.
- **arm64-v8a only** (~30 MB). `targetSdk` stays conservative (36) by default — do not bump it in a build; that's a separate E2E-tested decision.
- First build after a dependency change may be slow (Metro + native). ~1m30s on a warm cache.

### Version source of truth (bump BEFORE building)
| File | Field | Example |
|------|-------|---------|
| `app/app.json` | `version` | `"1.0.5"` |
| `app/android/app/build.gradle` | `versionCode` | `5` |
| `app/android/app/build.gradle` | `versionName` | `"1.0.5"` |
All three must agree. `versionCode` is a monotonically increasing integer; `versionName` is the human string. **Back up** `app.json` + `build.gradle` to `app/dougs_backups/<date>/` before editing (AGENTS.md plan-first + backup protocol).

### Re-release of the SAME version (no bump)
Sometimes you ship a bug-fix build at the **same** `versionName`/`versionCode` you just released (a no-bump re-release). This is a valid, recurring case — not an error. Procedure: confirm Allen wants the **same** version (e.g. "keep it 1.0.5"), then **skip** the bump entirely — leave `app.json`/`build.gradle` untouched (no backup needed since you're not editing them). Everything else in §3 is identical: build → verify → save to `shipped/` (use a descriptive dated name like `...-vXYZ-<label>-arm64.apk` so it's distinguishable from the prior same-version ship) → `-latest`/generic sha-matched → **re-affirm** the version `.txt` (it's already the right value, but `printf` it fresh so there's no doubt) → archive the *prior same-version dated* file(s) to `old_releases/` → NAS (back up the live APK first, then pipe) → log with a "re-release, NO version bump" heading. The distinguishing proof is the **bundle/APK sha-diff** against the prior same-version ship — that's your "new code is present" evidence when the version number doesn't change.

## 2. Verify the build (after `npm run apk`)
```bash
AAPT=~/Android/Sdk/build-tools/37.0.0/aapt2   # (adjust to installed build-tools)
APK=app/android/app/build/outputs/apk/release/app-release.apk
$AAPT dump badging "$APK" | grep -E "^package"     # confirm versionName / versionCode
unzip -l "$APK" | grep -oP 'lib/[^/]+' | sort -u    # must be ONLY lib/arm64-v8a
ls -lh "$APK"                                        # ~30 MB
sha256sum "$APK"                                     # record this sha for the log
```
To confirm NEW code is bundled (minified Hermes JS mangles names, so grep by function name won't work):
- compare the new APK/bundle **sha** to the previous live one — they must differ;
- grep the extracted `assets/index.android.bundle` for a **distinctive string literal** you added (survives minification), or `strings -n 6` + `comm -23` against the old bundle to see only-new strings.
- `npx tsc --noEmit` in `app/` must be clean before building.

## 3. Release procedure (the steps, in order)
1. **Build** new APK (and/or iOS zip) per §1.
2. **Save to `shipped/`** with a date-stamped name:
   `unguided-android-YYYYMMDD.apk` (or a more descriptive `unguided-android-YYYYMMDD-vXYZ-<label>-arm64.apk`).
3. **Copy to the "latest" + generic names** (both must equal the build, sha-matched):
   - `shipped/unguided-android-latest.apk`
   - `shipped/unguided-android.apk`
4. **Write the version files from source of truth** (one line, no trailing spaces):
   - `shipped/androidversion.txt` ← the `versionName` you set (e.g. `1.0.5`).
     (The release-log workflow says "from `app/pubspec.yaml`" — that's a **stale/Flutter carry-over**; the real source is `app.json` / `build.gradle` versionName. Same value either way.)
   - `shipped/iosversion.txt` ← `app/ios/Unguided/Info.plist` `CFBundleShortVersionString` (only change if you built iOS this round).
   - The download page (`welcome.html`) reads these `.txt` files — it does **not** parse the APK. If you skip this, the button shows the stale version.
5. **Move previous dated files** (older Android APKs / iOS zips from prior releases) into `shipped/old_releases/`. Keep the current dated file + the `-latest`/generic names in `shipped/`.
6. **Copy to The Storm (NAS live)**:
   - **Real NAS path:** `/volume1/Servers/the-storm/static/app/` (this is bind-mounted into the `storm` Docker container at `/app/static`).
   - Copy `unguided-android-latest.apk`, `unguided-android.apk`, **and `androidversion.txt`** there.
   - The Storm download page is served on **:8001** from that container, so these files go live immediately.
7. **Log it** in `shipped/release-log.md` with time (GST): what changed, version, artifacts + sha256, version files, GitHub push state.

### Deploying to the NAS (verified 2026-12-07)
The Storm static dir is on the NAS at **`/volume1/Servers/the-storm/static/app/`** — **not** `~/the-storm/...` (the old release-log wording was wrong; there is no `~/the-storm`).
SSH as `HouseOfFrank@192.168.1.252` (key-based, `BatchMode=yes`). **`scp`/`sftp` are broken on this NAS** — use the `cat | ssh` pipe:
```bash
# back up the live APK first
ssh -o BatchMode=yes HouseOfFrank@192.168.1.252 \
  "cp /volume1/Servers/the-storm/static/app/unguided-android-latest.apk \
     /volume1/Servers/the-storm/static/app/unguided-android-latest.apk.bak-pre-<date>"
# pipe the new APK in
cat shipped/unguided-android-latest.apk | \
  ssh -o BatchMode=yes HouseOfFrank@192.168.1.252 \
  "cat > /volume1/Servers/the-storm/static/app/unguided-android-latest.apk"
# bump the live version file
ssh -o BatchMode=yes HouseOfFrank@192.168.1.252 \
  "printf '1.0.5' > /volume1/Servers/the-storm/static/app/androidversion.txt"
# verify
ssh -o BatchMode=yes HouseOfFrank@192.168.1.252 \
  "sha256sum /volume1/Servers/the-storm/static/app/unguided-android-latest.apk; \
   ls -lh /volume1/Servers/the-storm/static/app/unguided-android-latest.apk; \
   cat /volume1/Servers/the-storm/static/app/androidversion.txt"
```
**Confirm the NAS sha256 == the local build sha** before calling it shipped.

## 4. Pitfalls (learned the hard way — don't repeat)
- **It's Expo, not Flutter.** There is no `pubspec.yaml`; don't go looking for one. Version lives in `app.json` + `build.gradle`.
- **NAS path is `/volume1/Servers/the-storm/static/app/`**, not `~/the-storm/...`. The old release-log "NAS live path" line was wrong; trust the bind-mount (`docker inspect` the `storm` container if in doubt).
- **scp/sftp broken on the NAS.** Use `cat | ssh "cat > ..."`.
- **`scp`/local `find`/`grep` over SSH with nested `$( )` and quotes** tends to mangle — keep remote commands flat (one simple command per ssh), verify with a follow-up `ls`/`sha256sum`.
- **Version-name vs embedded version can lie.** A file *named* `v105` was actually built at versionCode 4 / 1.0.4 once (Dec 6). Always trust **aapt2 `dump badging`** for the real embedded version, not the filename.
- **Minified Hermes bundle hides your code.** grep by function/identifier name fails (mangled). Verify by sha-diff + a distinctive string literal in `assets/index.android.bundle`.
- **Build before bumping is useless** — the version is baked into the APK at build time. Bump → build → verify.
- **Don't push to GitHub** without Allen's explicit "push" (and commit the source separately from the ship — the ship is `shipped/` + NAS, the git commit is independent).
- **`old_releases/`** is the archive for superseded dated files; keep `shipped/` tidy (current dated + `-latest` + generic only).

## 5. Quick checklist (per ship)
- [ ] `app.json` + `build.gradle` bumped (and backed up) — **or** confirmed no-bump re-release (see §1 "Re-release of the SAME version")
- [ ] `npx tsc --noEmit` clean
- [ ] `npm run apk` → `BUILD SUCCESSFUL`
- [ ] aapt2 shows new versionName/versionCode; ABI arm64-only; ~30 MB
- [ ] sha256 recorded; new code confirmed in bundle (sha-diff / literal grep)
- [ ] `shipped/<dated>.apk` saved; `-latest.apk` + `unguided-android.apk` copied (sha-matched)
- [ ] `shipped/androidversion.txt` (and `iosversion.txt` if iOS) updated
- [ ] previous dated files → `shipped/old_releases/`
- [ ] NAS `/volume1/Servers/the-storm/static/app/`: latest + generic + `.txt` copied; **sha MATCH**; old live backed up
- [ ] `shipped/release-log.md` entry added (time GST, changes, sha, push state)
- [ ] GitHub: committed? pushed? (only push on explicit "push")
