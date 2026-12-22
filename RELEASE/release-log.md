## Workflow

1. Build new APK and/or zip
2. Save to `shipped/` with date-stamped name: `unguided-android-YYYYMMDD.apk` / `unguided-ios-YYYYMMDD.zip`
3. Copy to `shipped/unguided-android-latest.apk` / `shipped/unguided-ios-latest.zip`
4. **Write the version files** from the source of truth:
   - `shipped/androidversion.txt` ← `app/app.json` `version` / `build.gradle` `versionName` (the old `app/pubspec.yaml` wording was a stale Flutter carry-over — this is an Expo app; fixed in the 2026-12-17 audit)
   - `shipped/iosversion.txt` ← `app/ios/Unguided/Info.plist` `CFBundleShortVersionString`
   - One line each, no trailing spaces.
5. Move previous dated files to `shipped/old_releases/`
6. Copy `-latest` files **and both `.txt` version files** to `the-storm/static/app/` (NAS live path: `/volume1/Servers/the-storm/static/app/`)
7. Log this entry in release-log.md **with time (GST)**

> The download page (`welcome.html`) reads the version off `androidversion.txt` / `iosversion.txt` — it does **not** parse the APK/zip. If the txt files aren't copied in step 6, the button shows the stale version. Keep them in lockstep with the binary.




## 1.1.3 — 2026-12-22 — 19:16 GST (Storm deployment)

**Android: 1.1.3 (versionCode 17) · iOS: unchanged**
- **App:** Pac-Man joystick larger hit area + swipe-back disabled during joystick input; Snake welcome title shortened to SNAKE.
- **Version source:** `app.json` / `build.gradle` / `config/app-config.ts` = 1.1.3; Android `versionCode 17`.
- **APK:** `shipped/unguided-android-20261222-v113-storm-arm64.apk` + `-latest` + generic; 3-way sha256 MATCH `a98443f53c83b96cb96cf7cac3904df94c5ef165ade4df35eb12688c832f2d7a`; aapt2-verified 1.1.3/versionCode 17, `lib/arm64-v8a` only.
- **Writer gate:** `tsc --noEmit` clean; `npm test` 105/105 + PBKDF2 oracle 4/4. Reviewer gate: 17/17 active probes passed; 2 out-of-scope probes skipped and documented.
- **Deploy:** NAS `/volume1/Servers/the-storm/static/app/` latest + generic + `androidversion.txt=1.1.3`; both old live APKs backed up `.bak-pre-20261222-191730`. **End-to-end verified:** served latest + generic downloads over `http://192.168.1.252:8001` sha256 == build sha256; served version file reads 1.1.3.
- **GitHub:** PUSHED 19:23 GST on Allen's explicit go — `main 8279216..460ac16` + tag `v1.1.3` (tag → `460ac16`). GitHub Release https://github.com/Aldubai78/unguided/releases/tag/v1.1.3 published; asset `app-arm64-v8a-release.apk` (36,472,439 bytes) downloaded and sha256/aapt2 re-verified == build.

---

## 1.1.2 — 2026-12-17 — 13:53 GST (Sync-safety line ships: check-in pre-flight + backup-stats + wrong-password fix + test-net gate)

**Android: 1.1.2 (versionCode 16) · iOS: unchanged (1.1.0 — no iOS build this round)**
- **This APK carries the whole 1.1.1 sync-safety line + today's fixes (1.1.1 was never shipped to the NAS; live went 1.1.0 → 1.1.2).**
- **Server (live since 12-16, in this release's scope):** sync-safety fix (`SYNC_PAUSED` guard) + `GET /app/backup-stats` (version-gated `X-Unguided-Client: 2`, NOT behind sync_paused, member-scoped counts).
- **App — profile counts:** HistoryScreen/PRsScreen now `refreshCounts()` after import/delete — Profile no longer shows stale 0/0 until the next workout save (Allen-caught).
- **App — backup/restore modals:** show phone counts vs SERVER counts (`backup-stats` probe); pre-flight check-in BEFORE the warning modal (NOT CHECKED IN → password modal → reauth → proceed); wrong-password silent-death fix (`reauth()` throws — both call sites now guarded by shared `showCheckInFailed` modal); informational modals singleTap + hideCancel (one-tap OK, no arm-and-shake, no ghost cancel); "Incorrect username or password" capitalized at source (4 throw sites).
- **Infra — test net + release gate:** native `node --test` runner w/ resolver hook (extensionless src imports + expo-modules-core stub), 77 tests + PBKDF2 byte-oracle 4/4; gate = `tsc --noEmit` + `npm test` green BEFORE every build (RELEASE/test-gate.md; moved from workspace PLANS/ on 2026-12-17). Pure `src/serverProbe.ts` extraction + 9 conformance tests.
- **Version source of truth:** app.json 1.1.2 · build.gradle versionCode 16 / versionName 1.1.2 · config/app-config.ts 1.1.2 (bump commit 28d8678). Backed up to app/dougs_backups/.
- **APK:** shipped/unguided-android-20261217-v112-checkin-fixes-arm64.apk + -latest + generic (3-way sha MATCH; aapt2-verified versionName=1.1.2 versionCode=16, lib/arm64-v8a only). sha256 `6488d8c917e0615f7b704b143d9c2183c6548ff50f8664c5404a3a61a85d282e`.
- **Deploy:** NAS `/volume1/Servers/the-storm/static/app/` latest + generic + `androidversion.txt=1.1.2`; old live backed up `.bak-pre-20261217-v112`. **End-to-end verified: downloaded the SERVED apk over :8001 — sha256 == build sha256**; served version file reads 1.1.2 (welcome.html label is dynamic — no HTML edit needed).
- **Acceptance (on-device, Android):** Allen sign-off 13:51 — 4-scene script (install, happy-path check-in, wrong-password → CHECK-IN FAILED one-tap OK, cancel path) + hideCancel modal check.
- **GitHub:** PUSHED 13:54 GST on Allen's explicit go — `main aac4242..2dfd349` (29 commits) + tag `v1.1.2` on github.com/Aldubai78/unguided; remote verified via `git ls-remote` (main = 2dfd349, tag ref present); local main in sync with origin.
- **Follow-up flag:** RELEASE.md's ssh deploy key (`HouseOfFrank@192.168.1.252`) now returns Permission denied (publickey,password) — deployed via CIFS mount + URL end-to-end sha instead. Key/doc needs refresh. **(Resolved by the 2026-12-17 audit: deploy docs now specify CIFS-mount + served-URL end-to-end sha verification; key left dead pending Allen's decision.)**
- **GitHub Release + docs push (2026-12-20 17:11 GST):** Release **v1.1.2 published** (github.com/Aldubai78/unguided/releases/tag/v1.1.2; tag → `2dfd349`; asset `app-arm64-v8a-release.apk`, 36,467,267 bytes, aapt2-verified embedded 1.1.2/vc16 + sha256 match before attach; notes: `dougs_backups/release-notes-v1.1.2.md`). `releases/latest` verified = v1.1.2, draft=false, prerelease=false. Also **pushed** the 3 docs/iOS-prep commits `2dfd349..c65db33` on Allen's explicit go (17:10 GST); remote main = `c65db33` verified via `rev-list` 0/0 + `ls-remote`.

---

## 1.1.0 — 2026-12-14 — 18:13 GST (Pac-Man control overhaul + haptics — first feature bump)

**Android: 1.1.0 (versionCode 14) · iOS: 1.1.0 (Info.plist bumped; EAS build submitted to TestFlight)**
- **Pac-Man D-pad geometry (final):** flush pack, zero gaps, congruent rotated side
  buttons (left/right taller-than-wide), tightened centre gap, overflow-proof sizing
  math, outlines on. "L1" header so lives icons fit Android.
- **Control responsiveness package (Allen: "controls don't feel great"):**
  (1) touch-down firing (onPressIn) — killed 50-150ms release lag;
  (2) 3-deep de-duped input buffer (pacDirBuffer) — corner sequences survive;
  (3) mid-tick turns gated to cell landings (alpha <= 0.05) — snappy, never early;
  (4) instant reversal (opposite dir flips mid-slide). Save-game backfill for old
  saves missing pacDirBuffer (crash-on-resume guard).
- **Haptics:** expo-haptics light impact on every Pac-Man D-pad press AND every
  Snake LEFT/RIGHT steer (Snake also moved to onPressIn). No-op in Expo Go;
  native-build only.
- **In-app version string fix:** config/app-config.ts appVersion was stale "1.0.11"
  (profile footer + sync handshake) — bumped to 1.1.0. First build (sha 50619e6f)
  had the stale string; rebuilt + redeployed (sha 28fa7ec2) after Allen spotted it.
- **Version source of truth:** app.json 1.1.0 · build.gradle versionCode 14 /
  versionName 1.1.0 (was stale "1.0.11") · Info.plist 1.1.0. Backed up to
  app/dougs_backups/2026-12-14-v110/.
- **APK:** shipped/unguided-android-20261214-v110-pacman-controls-haptics-arm64.apk
  + -latest + generic (35 MB, arm64-v8a only, tsc clean, aapt2-verified
  versionName=1.1.0 versionCode=14). sha256 28fa7ec2ddfa30df29c3cbbbb8aa812d899d63bec5e7108d54afc386d148132a.
- **Deploy:** NAS the-storm/static/app/ latest + generic + androidversion.txt=1.1.0.
  sha256 MATCH. Old live backed up .bak-pre-20261214-v110. Download page serves
  version dynamically from the .txt (no hardcoded label).
- **iOS:** eas.json submit.production.ios.ascAppId set to 6844205874 (was missing →
  auto-submit failed; fixed). EAS build a43e9953-fac3-4976-b96e-4926740a040a uploaded;
  submit to TestFlight in progress.
- **GitHub:** NOT pushed (awaiting explicit go). Local commit pending.

## 1.0.6 — 2026-12-07 — 22:50 GST (Chamber root-level overlay — kills iOS Home flash)

**Android: 1.0.6 (versionCode 6) · iOS: unchanged — Android-only build (iOS verified by Allen, not rebuilt)**

The Home→Chamber flash: after the descent overlay lifted, Home bled through for ~3–5 frames
before the Chamber lobby painted. Root cause: the overlay was a native `<Modal>`, and iOS holds
up the native-stack screen swap until the modal closes — so the overlay was removed before the
Chamber route had painted. **Fix: render the descent overlay at the app ROOT (after the
NavigationContainer) as a plain absolute `<Animated.View>` that paints ABOVE every screen.** A
View can't hold up iOS's screen swap, so ChamberLanding paints underneath and the overlay simply
fades over the already-painted Chamber — no flash.

- **`src/chamberOverlayHost.ts`** (new) — module handle bridge. `App.tsx` registers the overlay
  handle on mount; `AppHeader` reads it on demand (no prop drilling through the navigator).
- **`ChamberEntryOverlay.tsx`** — `<Modal>` → root `Animated.View` (absoluteFill, opaque, zIndex/
  elevation 1000, pointerEvents auto). Whole overlay fades in (300ms) / out (200ms) via JS
  Animated; message loop starts from a `useEffect(visible)` (replaces the old `<Modal onShow>`).
  **Review hardening:** (1) visible effect guarded by `sequenceStarted` (no re-fire on re-render);
  (2) `doHide` run-once via `hiddenRef` — the Chamber-ready signal + 3s safety timer can't
  double-fade; (3) `open()` + unmount both `stopAnimation()` + `setValue(0)` on all animated values
  (no half-faded state on re-open); (4) full unmount cleanup; (5) `BackHandler` blocks back-press
  while visible (the `<Modal>` did this natively); (6) `elevation: 1000` on Android so the absolute
  View paints above the native navigator's screens (bump if anything shows through).
- **`App.tsx`** — overlay rendered at root, after the `NavigationContainer`.
- **`AppHeader.tsx`** — dropped local descent state/render; reads `chamberOverlay()` host.
- **Egg (leaderboard password) left untouched** per Allen — the old test PRs were the false
  positives; egg is working as designed.
- **Bumped:** `app.json` version 1.0.5→1.0.6; `build.gradle` versionCode 5→6, versionName
  1.0.5→1.0.6. All three agree. Backed up to `app/dougs_backups/20261207-v106-bump/`.
- **APK:** `shipped/unguided-android-20261207-v106-chamberroot-arm64.apk` + `-latest` +
  `unguided-android.apk` (30M / 31210653 bytes, arm64-v8a only, tsc clean, aapt2-verified
  1.0.6/versionCode 6). sha256 = `b3f6c4ab404524058cd044af41f92cdf42f336e8fc28edbfbf3d2c4e87a87c93`.
- **Bundle:** new vs prior live sha-diff DIFFER; 278 only-in-new strings; chamber literals present
  (`Heading down to the chamber`, `BackHandler`, `/api/chamber/state`, `/api/chamber/doug`).
- **Version files:** `shipped/androidversion.txt` = `1.0.6` (5 bytes, no trailing newline); iOS
  untouched (`iosversion.txt` stays `0.1.4` — no iOS build this round).
- **Archived:** prior dated `unguided-android-20261207-v105-prfix-arm64.apk` → `shipped/old_releases/`.
- **Deploy:** NAS `the-storm/static/app/unguided-android-latest.apk` + `unguided-android.apk`
  (both sha `b3f6c4ab…` MATCH local) + `androidversion.txt=1.0.6`. Prior live backed up
  `.bak-pre-20261207-v106`. Served live on :8001 at `/static/app/` (HTTP 200, content-length
  31210653, version.txt reads `1.0.6`).
  *(NAS gotcha: `printf '1.0.6' > …` with a nested `$(cat)` in the ssh one-liner silently no-oped —
  had to re-write the version file with a flat command. Classic §4 quoting trap.)*
- **GitHub:** ✅ **Committed 2026-12-07** — `3b69efd` on `main` (4 files: App.tsx, AppHeader.tsx,
  ChamberEntryOverlay.tsx, src/chamberOverlayHost.ts; +201/-51). **NOT pushed** (awaiting explicit
  "push").
- **E2E:** ✅ **2026-12-07 — Allen iPad-tested the iOS build — "BOOM. Chamber fixed."** No Home
  flash. Android build is this 1.0.6 release (code is identical; the overlay code is
  platform-agnostic JS Animated). Android on-device confirm pending Allen.

## 1.0.5 — 2026-12-07 — 18:25 GST (PR/egg fixes — re-release, NO version bump)

**Android: 1.0.5 (versionCode 5, unchanged) · iOS: unchanged — Android-only re-release**

Same version number as the 17:09 ship; this is a **re-release of 1.0.5** with three
post-ship fixes (no bump — Allen confirmed "keep it as 1.0.5").

- **Fix 1 — PR egg-4 message:** `CalculatorScreen.tsx` egg-4 popup body →
  `4/5 — Where does your snake TOP score rank on the World Wide Table? 🥚` (was
  `4/5 — Your 5-rep pac-max is X kg. Where does your TOP score rank? 🥚`). Kept the `4/5` prefix.
- **Fix 2 — PR egg-4 sound:** `EggToast.tsx` stage cue gate `>= 4` → `>= 5`. Stages 1–4 now play
  the coin/1-up cue; only stage 5 (World Wide Table) plays the easter-egg-complete cue. (Egg 4 was
  wrongly playing the complete sound; egg 5 keeps it — correct.)
- **Fix 3 — double-tap reset silent:** `AppHeader.tsx` `onSharkTap` `useCallback` dep array
  `[]` → `[toast]`. Root cause: the empty deps captured `toast` as `null` (its first-render value,
  before `<EggToast>`'s mount `useEffect` calls `setToast(ref)`), so `toast?.open()` silently
  no-oped while `resetEgg()` still ran — "silently completing." Adding `toast` re-binds the
  handler once the handle mounts → the golden reset toast + SMB pipe cue now fire.

- **Bumped:** NONE — versionName 1.0.5 / versionCode 5 unchanged (re-release).
- **APK:** `shipped/unguided-android-20261207-v105-prfix-arm64.apk` + `-latest` + `unguided-android.apk`
  (30M, arm64-v8a only, tsc clean, aapt2-verified 1.0.5/versionCode 5).
  sha256 = `d582ce77c92f432b266df2798df4d591ed6a272a5c3d45a1fb524cb21c589863`.
- **Bundle:** new vs prior live sha-diff DIFFER (new code confirmed; old PR message literal gone).
- **Version files:** `shipped/androidversion.txt` = `1.0.5` (5 bytes, no trailing newline); iOS untouched.
- **Archived:** prior dated builds → `shipped/old_releases/` (20261207-v105-egg5 + 20261207 generic).
- **Deploy:** NAS `the-storm/static/app/unguided-android-latest.apk` + `unguided-android.apk`
  (both sha `d582ce77…` MATCH) + `androidversion.txt=1.0.5`. Live 1.0.5 (egg-5) backed up
  `.bak-prfix-20261207`. Served live on :8001.
- **GitHub:** NOT pushed (awaiting explicit go).
- **E2E:** ✅ **2026-12-07 — Allen device-tested all three fixes — PASS** (PR egg-4 msg, egg-4 coin sound / egg-5 complete, double-tap golden reset toast + SMB pipe). Fully verified, not just code-level.
- **Git:** ✅ **Committed 2026-12-07** — two focused commits on `main`: `b114228` (egg-5 feature + release infra, 18 files) + `2e74128` (3 PR fixes). Repo now at 1.0.5 / versionCode 5. **NOT pushed** (awaiting explicit go).

## 1.0.5 — 2026-12-07 — 17:09 GST (Easter-egg progression → 5 steps + golden EggToast reset)

**Feature: 5-step Pac-Man easter egg (was 4).** New step 5 gates the unlock on a WWT10 leaderboard sync; unlock (`isUnlocked`) now requires progress >= 5.

- `pacmanProgress.ts` — `PROG_MAX`/threshold now 5 (was 4); `isUnlocked()` = `progress >= 5`; `progressToPillProgress()` maps 1..5 → 20/40/60/80/100; `reset()` also clears the `egg.arcadeSeen` flag (so the full 25s intro replays after a reset).
- `WWT10Overlay.tsx` — **egg 5 hook** (`fireEgg5`, once-guarded): on a successful leaderboard sync when Pac-Man is NOT yet unlocked, `egg.recordStage(5)` → egg-5 toast ("TOP synced. PAC-MAN unlocked. 🟡").
- `AppHeader.tsx` — double-tap 🦈 reset upgraded from a plain `Alert` to the **golden EggToast** ("Easter egg reset…", `stage: 0`), plays the SMB pipe sound (`smbpipe.wav`) before the reset confirms.
- `SnakeScreen.tsx` — "stuck?" mantra now checks `egg.hasStarted()`; if progress > 0 it shows the reset hint ("double-tap the shark"), else the original 0/5 "pause at 30" nudge.
- `sounds.ts` / `sounds.native.ts` — wired the `smbpipe` sound (web + native) for the reset toast.

**Version:** `app.json` 1.0.4 → 1.0.5, `build.gradle` versionCode 4 → 5, versionName "1.0.5". (The Dec 6 "v105-wwt10-dim" APK was actually embedded as versionCode 4 / 1.0.4 — it was just *named* v105; this is the true 1.0.5.)

**Artifacts:** `unguided-android-20261207-v105-egg5-arm64.apk` (30 MB arm64-v8a only, sha256 `45609ccc…`). Live `unguided-android-latest.apk` + `unguided-android.apk` updated (sha-matched the build).

**Version files:** `androidversion.txt=1.0.5` (shipped/ + the-storm/static/app/). iOS not rebuilt this round (Info.plist 0.1.3).

**tsc:** clean (0 errors).

**GitHub:** source changes are working-tree only (not yet committed — HEAD == origin/main at `cf53c83`). Allen: do NOT push.

---

## 1.0.4 — 2026-12-05 — 22:37 GST (Keyboard-lift fix: manual kbHeight, no KAV)

**Claude's four-dots fix:** the `behavior="position"` KAV from the 1.0.4-pos build collapsed the inline card to zero width (only padding/borders showed — four colored dots). Claude diagnosed: `position` mode wraps children in an extra inner View that sizes to its content; `absoluteFill` inside a content-sized box = 0×0.

**Fix:** drop the KAV from the inline path entirely. Track keyboard height manually with `Keyboard.addListener` and set `paddingBottom` on the `overlayInline` wrapper to `28 + kbHeight`. The overlay is a full-screen flex box with `justifyContent: "center"`, so the card re-centers in the space left above the keyboard. No frame measuring, no offset to tune. Works on edge-to-edge SDK 54 where the window doesn't resize when the keyboard opens.

**Changes:** `FreakConfirm.tsx` — added `Keyboard` import, `kbHeight` state + effect, ternary on the wrapper style (`[styles.overlayInline, { paddingBottom: 28 + kbHeight }]`), two-line inline branch (`return visible ? cardContent : null`), deleted `kavInline` style.

**Artifacts:** live `unguided-android-latest.apk` (30 MB arm64, sha256 `d2b065cf…`). `app.json` bumped 1.0.2 → 1.0.4.

**Version files:** `androidversion.txt=1.0.4` (shipped/ + the-storm). iOS unchanged (0.1.3, not rebuilt this round).

**GitHub:** still UNPUSHED.

---

## 1.0.3 — 2026-12-05 — 19:18 GST (REVERT to pre-today baseline)

**Revert: 1.0.4c (Claude's form fix) did NOT work on-device — "Still broken." Rolled back to the last known-good shipped state (1.0.3, Bug 1 fix) per Allen.**

- **Source restored to git HEAD** (`0c8a54b`, Nov 25, 1.0.3): `FreakConfirm.tsx`, `WWT10Overlay.tsx`, `android/app/build.gradle`, `app.json`, `ios/Unguided.xcodeproj/project.pbxproj`, `ios/Unguided/Info.plist`. Working tree == HEAD. tsc clean. (The broken 1.0.4c source is preserved in `dougs_backups/20261205-revert/`.)
- **Artifacts:** live `unguided-android-latest.apk` + `.apk` (shipped/ + the-storm/static/app/) restored to the **1.0.3 Bug 1 fix build** (31,164,369 bytes, sha256 `878aba31…`). The broken 1.0.4c APKs backed up to `dougs_backups/20261205-revert-artifacts/` before overwriting.
- **Version files:** `androidversion.txt=1.0.3`, `iosversion.txt=0.1.3` (both shipped/ + the-storm). Bumped welcome.html Android label back v1.0.4 → v1.0.3. iOS label unchanged (v1.0.2, not rebuilt this round).
- **Note:** the 16:40 "1.0.3" (Bug 1 KAV) and 18:36 "1.0.4 (real)" (v104b) builds from earlier today are **superseded/retired** — the form was still broken on-device after both. Pre-today source (Nov 25) does NOT include the Bug 1 KAV fix; it's the last *shipped-and-working* code. If the form is re-attempted, the Claude design lives in `claude-prompt-form-2026-12-05.md` + `dougs_backups/20261205-revert/`.
- **GitHub:** still UNPUSHED.

---

# Unguided Release Log

| Time (GST) | Date | Action | File | Size | Notes |
|------------|------|--------|------|------|-------|
| 22:15 | 2026-12-05 | Released v1.0.4-pos | unguided-android-20261205-v104-pos-arm64.apk | 30 MB | **Bug 2 (leaderboard password form) — `position` KAV fix.** `FreakConfirm.tsx` inline overlay now uses `position` (not `padding`) to translate the card up by keyboard height. Card stays an inline `View` (no nested-Modal trap, unlike v104c). tsc clean. aapt2: versionName=1.0.4 versionCode=4, ABI=arm64-v8a only. |
| 22:15 | 2026-12-05 | Deployed | NAS the-storm/static/app/unguided-android-latest.apk | 30 MB | sha256 MATCH `70e69a9869aed2e7c476cc464511a615a334bf0bc91b98170e0b31d36e36ae78`. androidversion.txt=1.0.4. `cat \| ssh HouseOfFrank@192.168.1.252`. GitHub UNPUSHED. |
| 22:15 | 2026-12-05 | On-device PENDING | v1.0.4-pos form test | — | Center→lift→return + Chamber regression. |
| 21:07 | 2026-11-08 | Moved to old_releases | unguided-android-20261108.apk | 92 MB | 4-ABI APK, superseded by arm64-v8a. |
| 21:43 | 2026-11-08 | Moved to old_releases | unguided-ios-xcode-20261108.zip | 4.9 MB | Xcode-only zip. |
| 15:26 | 2026-11-16 | Moved to old_releases | unguided-ios-xcode-20261116.zip | 4.9 MB | Xcode-only zip, superseded by full app zip. |
| 10:44 | 2026-11-18 | Created | unguided-ios-20261118.zip | 17 MB | Full app folder for Xcode build (496 files). Supersedes old 4.9 MB Xcode-only zips. |
| 13:23 | 2026-11-18 | Rebuilt | unguided-android-20261118.apk | 30 MB | James text-fit changes integrated. arm64-v8a. |
| 13:23 | 2026-11-18 | Created | unguided-android-latest.apk | 30 MB | Copy of 20261118. |
| 13:23 | 2026-11-18 | Updated | unguided-ios-20261118.zip | 17 MB | James text-fit + pod install. Supersedes previous zip. |
| 14:39 | 2026-11-18 | Rebuilt | unguided-android-20261118b.apk | 30 MB | Chamber descent fix (onShow gate + React.memo), "Unlocking" label, Snake 152px buttons. |
| 14:39 | 2026-11-18 | Rebuilt | unguided-android-latest.apk | 30 MB | Copy of 20261118b. |
| 14:52 | 2026-11-18 | Rebuilt | unguided-ios-20261118b.zip | 6.3 MB | Full app structure (ios/, android/, screens/, components/, src/, config/, assets/, test/, shims/, tools/, plugins/). Includes James text-fit + descent changes. Supersedes 17MB zip (wrong structure). |
| 14:52 | 2026-11-18 | Rebuilt | unguided-ios-latest.zip | 6.3 MB | Copy of 20261118b. |
| 14:52 | 2026-11-18 | Moved to old_releases | unguided-android-20261118.apk | 30 MB | Superseded by 20261118b. |
| 14:52 | 2026-11-18 | Moved to old_releases | unguided-ios-20261118.zip | 17 MB | Superseded by 20261118b (wrong structure, 496 files). |
| 14:52 | 2026-11-18 | Published | GitHub Release v1.0.1 | — | APK + iOS zip. Commit 45005f7. |
| 17:07 | 2026-11-23 | Rebuilt | unguided-android-20261123.apk | 30 MB | New Tailscale funnel URL (hofserver:8443). arm64-v8a. |
| 17:07 | 2026-11-23 | Updated | unguided-android-latest.apk | 30 MB | Copy of 20261123. |
| 17:07 | 2026-11-23 | Rebuilt | unguided-ios-latest.zip | 17 MB | New Tailscale funnel URL. 505 files. |
| 17:07 | 2026-11-23 | Moved to old_releases | unguided-android-20261118b.apk | 30 MB | Superseded by 20261123. |
| 17:07 | 2026-11-23 | Moved to old_releases | unguided-ios-20261118b.zip | 6.3 MB | Superseded by 20261123. |
| 17:07 | 2026-11-23 | Deployed | the-storm/static/app/ | — | APK + iOS zip for 8001 download page. |
| 13:23 | 2026-11-25 | Rebuilt | unguided-android-20261125-release.apk | 30 MB | Funnel URL fix (no localhost:8001 fallback on native) + DebugPanel removed. arm64-v8a. On-device verified (sign-in, Chamber, all connections). |
| 13:49 | 2026-11-25 | Updated | unguided-android-latest.apk | 30 MB | Copy of 20261125-release. |
| 13:50 | 2026-11-25 | Rebuilt | unguided-ios-20261125.zip | 5.0 MB | Funnel URL fix + DebugPanel removed. 164 files. |
| 13:51 | 2026-11-25 | Updated | unguided-ios-latest.zip | 5.0 MB | Copy of 20261125. |
| 13:49 | 2026-11-25 | Moved to old_releases | unguided-android-20261123.apk | 30 MB | Superseded by 20261125-release. |
| 13:49 | 2026-11-25 | Moved to old_releases | unguided-android-latest.apk (20261123 copy) | 30 MB | Superseded. |
| 13:49 | 2026-11-25 | Moved to old_releases | unguided-ios-latest.zip (20261123) | 5.9 MB | Superseded by 20261125. |
| 13:49 | 2026-11-25 | Deleted | unguided-android-debug-20261125.apk, -debug-20261125b.apk | 60 MB | Field-test builds; superseded by release. Backed up to dougs_backups/ pre-delete. |
| 20:52 | 2026-11-25 | Rebuilt | unguided-android.apk (1.0.3) | 30 MB | DuckDNS/NPM URL (storm.houseoffrank.duckdns.org). Replaces Tailscale funnel. arm64-v8a. |
| 20:53 | 2026-11-25 | Deployed | NAS the-storm/static/app/unguided-android-latest.apk | 30 MB | 1.0.3 via DuckDNS/NPM. Verified via public URL. |
| 21:13 | 2026-11-25 | Rebuilt | unguided-ios-20261125-duckdns.zip | 5.0 MB | DuckDNS/NPM URL. 164 files. Supersedes unguided-ios-20261125.zip. |
| 21:41 | 2026-11-25 | Rebuilt | unguided-ios-20261125-duckdns.zip | 5.0 MB | Version bumped to 0.1.3 (build 3 for James). Info.plist + pbxproj. DuckDNS URL. 164 files. |
| 21:41 | 2026-11-25 | Updated | unguided-ios-latest.zip | 5.0 MB | Copy of 0.1.3 duckdns zip. Deployed to Storm + NAS. Verified via public URL. |


| 19:24 | 2026-11-26 | Fixed | androidversion.txt = 1.0.3, iosversion.txt = 0.1.3 | — | Version now read from txt files (no APK/zip parsing). |
| 19:24 | 2026-11-26 | Updated | unguided-android-latest.apk → 1.0.3 build | 30 MB | Was 0.1.0; now matches DuckDNS 1.0.3. Deployed to NAS. |
| 19:24 | 2026-11-26 | Updated | welcome.html (the-storm template) | — | Replaced binary-parsing loadVersions() with txt fetch. Deployed to NAS /volume1/Servers/the-storm/templates/. |
| 16:40 | 2026-12-05 | Rebuilt | unguided-android-20261205.apk (1.0.3) | 30 MB | Bug 1 fix: KAV (Knees-And-Velvet) added to FreakConfirm.tsx (3×). Built from PC projects/unguided/app (live source). arm64-v8a. tsc clean. |
| 16:40 | 2026-12-05 | Updated | unguided-android-latest.apk | 30 MB | Copy of 20261205. |
| 16:40 | 2026-12-05 | Deployed | NAS the-storm/static/app/unguided-android-latest.apk | 30 MB | 1.0.3 + Bug 1 fix. androidversion.txt=1.0.3. Byte-identical to staged (31,164,369 bytes). Old live APK backed up .bak-20261205. NOTE: 2 commits (1.0.2, 1.0.3) + this fix still UNPUSHED to GitHub — push pending Bug 2 test. |
| 17:55 | 2026-12-05 | Rebuilt | unguided-android-20261205-v104-arm64.apk (1.0.4) | 30 MB | Bug 2 fix (KAV absoluteFill) + versionCode 4. arm64-v8a only. **ABI fix:** AGP 9.1 dropped the implicit arm64 default → `assembleRelease` was shipping a universal 4-ABI APK (~92 MB). `ndk.abiFilters` is ignored by AGP 9.1; added `splits { abi { enable true; reset(); include 'arm64-v8a'; universalApk false } }` to `buildTypes.release` → single arm64-v8a APK, output renamed `app-arm64-v8a-release.apk`. aapt2-verified versionName=1.0.4 versionCode=4. |
| 17:55 | 2026-12-05 | Moved to old_releases | unguided-android-20261205.apk (1.0.3) | 30 MB | Superseded by 1.0.4. |
| 17:55 | 2026-12-05 | Deployed | NAS (HoFServer) the-storm/static/app/unguided-android-latest.apk | 30 MB | 1.0.4 arm64-v8a (31,164,389 bytes). **Uploaded via `cat \| ssh` pipe — `scp` over this NAS SSH is broken (all ABIs + /tmp fail). sha256 verified MATCH `a7c92d67…`.** androidversion.txt=1.0.4 on NAS. NOTE: Storm is 192.168.1.252 (HoFServer) NOT 1.0.3 entry's 192.168.1.106. GitHub (1.0.2/1.0.3/1.0.4 commits) still UNPUSHED — awaiting explicit go. |
| 18:16 | 2026-12-05 | Rebuilt | unguided-android-20261205-v105-arm64.apk (1.0.5) | 30 MB | **Bug 2 RE-fixed (the 1.0.4 fix left the card pinned high, not centered).** Inline `FreakConfirm` now MIRRORS the Chamber/Modal path exactly: `KeyboardAvoidingView` is the OUTER `flex:1` container and the `absoluteFill` centered overlay View is INSIDE it. Card sits dead-center until the password field is focused, then lifts on keyboard — identical to the Chamber entry form. tsc clean. |
| 18:16 | 2026-12-05 | Updated | unguided-android-latest.apk | 30 MB | Copy of v105 (31,164,389 bytes). |
| 18:16 | 2026-12-05 | Deployed | NAS (HoFServer) the-storm/static/app/unguided-android-latest.apk | 30 MB | 1.0.5 arm64-v8a (31,164,389 bytes). `cat \| ssh` pipe, **sha256 MATCH `c8fe6d1b…`** (byte-identical to local built+tested APK). androidversion.txt=1.0.5 on NAS. Old live 1.0.4 backed up `.bak-20261205-v104`. aapt2: versionName=1.0.5 versionCode=5, ABI=arm64-v8a only. GitHub still UNPUSHED — awaiting explicit go. **❌ RETIRED 18:36 — card rendered below the bottom of the screen, fully covered by the keyboard.** |
| 18:36 | 2026-12-05 | **Released v1.0.4 (real)** | unguided-android-20261205-v104b-arm64.apk | 30 MB | ✅ **Leaderboard form STRUCTURAL fix (not a KAV tweak).** The broken 1.0.4a/1.0.5 attempts both failed for the same structural reason: the inline `FreakConfirm` was `absolute`-positioned *inside* the small ~76%-height, big-`paddingTop`, **non-flex** `modalBody` card, so its `KeyboardAvoidingView` had no room to shift the card (1.0.4a→pinned high; 1.0.5→below bottom/under keyboard). Fix: in `WWT10Overlay.tsx` the inline form is now a **full-screen SIBLING of `modalBody`** (covering the whole `modalBack`), giving the KAV real room to center the card, lift on keyboard, drop back — genuinely mirroring Chamber (whose `<Modal>` is a full-screen window). tsc clean. Version **1.0.4** (versionCode 4, targetSdk 36, arm64-v8a only). |
| 18:36 | 2026-12-05 | Deployed | NAS (HoFServer) the-storm/static/app/unguided-android-latest.apk | 30 MB | 1.0.4 (real) arm64-v8a (31,164,397 bytes). `cat \| ssh` pipe, **sha256 MATCH `ad499d20f161c57103301fc1a39a7d57d671e02ce73f88fbd91bca104235d930`** (built == staged == NAS). androidversion.txt=**1.0.4** on NAS. Old live 1.0.5 backed up `.bak-20261205-v105`. Broken 1.0.4a + 1.0.5 APKs retired from shipped/ (backed up to `app/dougs_backups/`). aapt2: versionName=1.0.4 versionCode=4, ABI=arm64-v8a only. Awaiting on-device test (center → lift → drop). GitHub still UNPUSHED — awaiting explicit go. |

## 1.0.4 (real) — 2026-12-05 — 18:36 GST

**Bug 2 (leaderboard password form) — final structural fix.**

- **Root cause (why 3 attempts failed):** the inline `FreakConfirm` was `absolute`-positioned *inside* the small, centered, ~76%-height `modalBody` card (big `paddingTop`, **not a flex column**). That parent had no vertical room for the form's `KeyboardAvoidingView` to shift the card, and never re-centered when the keyboard shrunk the available space. So every KAV-nesting permutation produced the wrong result: 1.0.4a → card pinned high; 1.0.5 → card below the bottom / fully under the keyboard. **Chamber avoids all of this because its `<Modal>` is a full-screen window.**
- **Fix:** `app/components/WWT10Overlay.tsx` — moved `<FreakConfirm handle={setConfirm} inline />` from inside `modalBody` to a **sibling of it** (still inside the full-screen `modalBack`). The inline overlay now resolves against the full-screen ancestor, so its KAV has real room to: center the card by default → lift on keyboard → drop back. This is the genuine structural mirror of Chamber, not just a copy of its markup. `FreakConfirm.tsx` unchanged (KAV already outer `flex:1` + `absoluteFill` inner — correct once the parent is full-screen).
- **Version:** back to **1.0.4** (versionCode 4) — per Allen, we do NOT advance past 1.0.4 until the form actually works on-device. The broken 1.0.4a and 1.0.5 builds are retired (backed up to `app/dougs_backups/`, not hard-deleted).
- **Files changed:** `WWT10Overlay.tsx` (form re-parented to full-screen sibling), `android/app/build.gradle` (versionCode 4 / versionName 1.0.4).
- **Built:** `npm run apk` (Expo/Gradle `assembleRelease`), arm64-v8a only, BUILD SUCCESSFUL, tsc clean.
- **Staged:** `shipped/unguided-android-20261205-v104b-arm64.apk` + `-latest`, `androidversion.txt=1.0.4`.
- **Deployed:** NAS `the-storm/static/app/` via `cat | ssh`; sha256 MATCH `ad499d20…`.
- **Acceptance (on-device, Android):** 1) leaderboard → UPDATE → form **centered** (Cancel tappable). 2) tap password box → keyboard pops → card **lifts** (card + keyboard both visible). 3) dismiss keyboard → card **returns to center**. Chamber form must still work unchanged; iOS must still build.
- **GitHub:** 1.0.2 / 1.0.3 / 1.0.4 commits **UNPUSHED** — awaiting explicit go.

---

## 1.0.4c — 2026-12-05 — 19:06 GST (Claude's structural fix, supersedes v104b)

**Bug 2 (leaderboard password form) — Claude-designed fix, final structural pass.**

- **Fix (verbatim from Claude):** in `FreakConfirm.tsx` the inline overlay is a **single shared `layer`** (Pressable backdrop + centered card). The `KeyboardAvoidingView` for inline mode is now `kavInline` (`position:absolute; inset:0` — a full window, since KAV computes padding from its parent-relative frame and must span the whole window), and for modal mode `kavModal` (`flex:1`). The `<FreakConfirm inline />` is a **direct child of the leaderboard `<Modal>`, rendered last** (after `modalBack`), and that Modal now has `statusBarTranslucent` so its root frame is the full window incl. status bar — matching the Chamber form. Backdrop is a `Pressable` → `Keyboard.dismiss`; the card gets `onStartShouldSetResponder` so blank areas swallow taps (keyboard dismiss) but buttons/inputs still fire.
- **Files changed:** `app/components/FreakConfirm.tsx` (single `layer`, `kavInline`/`kavModal`, Pressable backdrop, responder props, removed `overlayInline`), `app/components/WWT10Overlay.tsx` (`statusBarTranslucent` + `<FreakConfirm inline/>` as direct Modal child, rendered last), `app/app.json` (1.0.4). Backups in `dougs_backups/`.
- **Version:** **1.0.4** (versionCode 4, targetSdk 36, arm64-v8a only) — held at 1.0.4 per Allen (no advance past 1.0.4 until the form works on-device). aapt2: versionName=1.0.4 versionCode=4, ABI=arm64-v8a only.
- **Built:** `npm run apk` (Expo/Gradle `assembleRelease`), BUILD SUCCESSFUL (30s), tsc clean.
- **APK:** `shipped/unguided-android-20261205-v104c-arm64.apk` + `-latest` (30 MB, arm64-v8a). Supersedes the 18:36 **v104b** build (retired to `old_releases/`).
- **Deploy:** `the-storm/static/app/` (local mirror path) — `unguided-android-latest.apk` + `.apk`; `shipped/` same. **All 4 copies sha256 MATCH `5a6966f8ba0005a9759710a8bee4c4ded2a82131faf670df278d594d7846535c`.** (Deployed via local `cp`; NAS `/volume1/...` is the same path.)
- **Version files (per workflow step 4/6):** `androidversion.txt=1.0.4` (from app.json), `iosversion.txt=0.1.4` (from Info.plist — was stale 0.1.3) written to **both** `shipped/` and `the-storm/static/app/`.
- **welcome.html:** static label bumped **v1.0.2 → v1.0.4** (Android line only; this copy has no `loadVersions()` txt-fetch — label is hardcoded). iOS left at v1.0.2 (not rebuilt).
- **Acceptance (on-device, Android — STILL PENDING):** 1) leaderboard → UPDATE → form **centered** (Cancel tappable). 2) tap password → keyboard → card **lifts** (card + keyboard both visible). 3) dismiss → card **returns to center**. Chamber form unchanged; one other FreakConfirm consumer (delete/import) still works.
- **GitHub:** 1.0.2 / 1.0.3 / 1.0.4 commits **UNPUSHED** — awaiting explicit go.

| 19:06 | 2026-12-05 | Released v1.0.4c | unguided-android-20261205-v104c-arm64.apk | 30 MB | Claude's form-structure fix (kavInline absolute + direct-child Modal + statusBarTranslucent). Supersedes v104b (→old_releases). sha256 5a6966f8….
| 19:06 | 2026-12-05 | Deployed | the-storm/static/app/unguided-android-latest.apk + .apk | 30 MB | All 4 copies sha256 MATCH 5a6966f8….
| 19:06 | 2026-12-05 | Fixed | androidversion.txt=1.0.4, iosversion.txt=0.1.4 | — | Both shipped/ + storm static/app/. iosversion was stale 0.1.3→0.1.4.
| 19:06 | 2026-12-05 | Moved to old_releases | unguided-android-20261205-v104b-arm64.apk | 30 MB | Superseded by v104c (Claude fix).
| 19:06 | 2026-12-05 | Updated | welcome.html (the-storm) | — | Android label v1.0.2→v1.0.4 (static; no txt-fetch in this copy). iOS left v1.0.2.
| 19:06 | 2026-12-05 | On-device PENDING | v1.0.4c form test | — | Center→lift→return + Chamber regression. GitHub UNPUSHED.

---

## 1.0.5 — 2026-12-05 (RETIRED)

## 1.0.5 — 2026-12-05
**Android: 1.0.5 (versionCode 5) · iOS: unchanged (0.1.4) — Android-only fix**
- **Fixed (Bug 2, properly this time):** Snake/Pacman leaderboard "UPDATE" password form.
  The 1.0.4 fix (KAV *inside* an `absoluteFill` root) stopped the "card jumps to top" bug
  but left the card permanently high on screen. Root cause: a padding `KeyboardAvoidingView`
  nested in an `absoluteFill` container inflates the card's resting position. 1.0.5 makes the
  inline path **structurally identical to the Chamber/Modal path**: KAV is the OUTER `flex:1`
  container, the `absoluteFill` centered overlay is INSIDE it. Result: card centered by default
  (tap Cancel), lifts on keyboard focus — exactly how the Chamber entry form behaves. Allen
  confirmed the target behavior by reading the Chamber code.
- **Bumped:** Android versionName 1.0.4→1.0.5, versionCode 4→5. iOS untouched.
- **APK:** `shipped/unguided-android-20261205-v105-arm64.apk` + `-latest` (31,164,389 bytes,
  arm64-v8a only, tsc clean, aapt2-verified 1.0.5/versionCode 5).
- **Deploy:** NAS `the-storm/static/app/unguided-android-latest.apk` + `androidversion.txt=1.0.5`.
  sha256 MATCH. Old 1.0.4 backed up `.bak-20261205-v104`.
- **GitHub:** NOT pushed (awaiting explicit go).

## 1.0.4 — 2026-12-05
**Android: 1.0.4 (versionCode 4) · iOS: 0.1.4 (matched to platform scheme)**
- **Fixed:** Snake/Pacman leaderboard "UPDATE" password form — the inline `FreakConfirm` overlay
  now wraps the card in an `absoluteFill` container with the `KeyboardAvoidingView` *inside* it.
  The earlier KAV-on-outer fix broke the card's centering/layout; this preserves the
  absolute-fill + centering while still pushing the card up above the keyboard.
- **Bumped:** Android versionName 1.0.3→1.0.4, versionCode 3→4. iOS 0.1.3→0.1.4 (Info.plist +
  both pbxproj MARKETING_VERSION). `app/app.json` left at 1.0.2 (not the build source).
- **APK:** `shipped/unguided-android-latest.apk` rebuilt (92.4 MB, aapt2-verified
  versionName=1.0.4 versionCode=4, zip integrity clean).
- **Deploy to Storm:** PENDING — Storm NAS (192.168.1.106) unreachable from PC (192.168.1.252)
  at build time; no CIFS mount/creds on the PC. Upload to `/volume1/Servers/the-storm/static/app/`
  once Storm is reachable.
- **GitHub:** NOT pushed (awaiting explicit go).
