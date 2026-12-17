# Unguided — Release Hub (START HERE)

**All Unguided release knowledge lives in this folder.** One index, obvious place,
no more scavenger hunts. Reorganized 2026-12-17 (docs were scattered across the
project root, `app/`, `shipped/`, and workspace `PLANS/`).

## Routing — what do you need?

| I want to… | Read |
|---|---|
| **Ship an Android APK** (build → verify → NAS live → log) | `android-apk-release.md` |
| **Android build details** (scripts, versions, aapt2, pitfalls) | `android-build.md` |
| **Ship iOS / TestFlight** (EAS build, submit, ASC key, key verification) | `ios-testflight.md` |
| **Run the release gate** (tsc + npm test before ANY build) | `test-gate.md` |
| **See ship history** (every release, what changed, shas, GST times) | `release-log.md` |
| **Set up iPad dev testing** (Metro/portproxy — NOT a release doc) | `../app/EXPO-GO-IOS.md` |
| **Old build plans / historical docs** | `../archive/` |

## Golden rules (permanent — learned the hard way)

1. **Gate before every build:** `npx tsc --noEmit` + `npm test` (77 tests + PBKDF2
   oracle) green — no exceptions, no "it's just a one-liner". Procedure: `test-gate.md`.
2. **Back up before modifying** → `app/dougs_backups/<date>/`. No silent overwrites.
3. **GitHub push ONLY on Allen's explicit "push".** Committing locally is free;
   publishing is a decision, not a default.
4. **Trust the embedded version, not the filename.** aapt2 `dump badging` for APKs;
   the ASC build record for iOS. A file named v105 was once really 1.0.4 (Dec 6).
   Build output is ABI-suffixed: `app-arm64-v8a-release.apk` (not the old `app-release.apk`).
5. **iOS: verify the stamped version BEFORE submitting.** Two past TestFlight builds
   were stamped `version: "1"` on App Store Connect (EAS remote/native version
   interplay). Check the build record; if the stamp is wrong, fix and rebuild —
   never submit a mis-stamped build. Details + the guardrail procedure:
   `ios-testflight.md`.
6. **iOS/ASC keys:** never regenerate the App Store Connect API key during a release
   window (regeneration silently kills the old key; EAS keeps sending the dead one —
   the "zombie key" trap, Dec 14). Verify the key independently BEFORE building
   (script in `ios-testflight.md`).
7. **NAS deploy:** the working path is the **CIFS mount** `~/NAS/` (= `/volume1/Servers/the-storm/`;
   static dir at `~/NAS/servers/the-storm/static/app/`). `scp`/`sftp` are broken on the NAS, and the
   **ssh deploy key is DEAD as of 2026-12-17** (Permission denied — do NOT regenerate or repair
   without Allen). After copying via the mount, **verify end-to-end over the served URL**
   (download the served APK on :8001, sha256-match the build) before calling anything shipped.
8. **Log every ship** in `release-log.md` with time (GST), changes, sha256, push state.
9. **Landing page is dynamic:** `welcome.html` fetches `androidversion.txt` /
   `iosversion.txt` from `static/app/` — keep the .txt files in lockstep with the
   binaries or the button shows a stale version.

## Version source of truth (all must agree before a build)

| File | Field |
|---|---|
| `app/app.json` | `version` |
| `app/android/app/build.gradle` | `versionCode` (monotonic int) + `versionName` |
| `app/config/app-config.ts` | `appVersion` (in-app display string) |
| `app/ios/Unguided/Info.plist` | `CFBundleShortVersionString` + `CFBundleVersion` (iOS) |
| `RELEASE/release-log.md` | history (never edited retroactively — superseding entries) |

## Folder map

```
projects/unguided/
├── RELEASE/            ← THIS FOLDER — all release docs (index = README.md)
│   ├── android-apk-release.md   (procedure: build→verify→shipped/→NAS→log)
│   ├── android-build.md         (build details + aapt2 + pitfalls)
│   ├── ios-testflight.md        (EAS build/submit + ASC key + verification script)
│   ├── test-gate.md             (tsc + npm test gate procedure)
│   └── release-log.md           (ship history, GST times)
├── shipped/            ← ARTIFACTS ONLY (APKs, zips, version .txt, old_releases/)
├── archive/            ← historical docs (old plans, checklists, Claude prompts)
└── app/                ← the Expo/RN app (dev docs live here, e.g. EXPO-GO-IOS.md)
```

## Quick checklist (condensed — full versions in each doc)

- [ ] Version sources of truth bumped + backed up (or confirmed no-bump re-release)
- [ ] Gate: tsc 0 + npm test green
- [ ] Build → verify embedded version (aapt2 / ASC record) + ABI + sha256 recorded
- [ ] `shipped/<dated>.apk` + `-latest` + generic (3-way sha match); version .txt updated
- [ ] Previous dated artifacts → `shipped/old_releases/`
- [ ] NAS live: back up old → deploy → **end-to-end sha verify via served URL**
- [ ] iOS: stamp verified on the build record BEFORE submit; internal TestFlight
- [ ] `release-log.md` entry (GST time, changes, sha, push state)
- [ ] GitHub: committed locally; pushed ONLY on Allen's explicit go
