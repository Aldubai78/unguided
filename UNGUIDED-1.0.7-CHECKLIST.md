# Unguided — Active Work List (one item at a time)

_One item at a time. Slow and steady. Parked items untouched until their turn._
_Status: 🔲 todo · 🔄 in progress · ✅ done_

## ✅ DONE #1: Broadcast the chaos flag to all chamber clients — TESTED on device 2026-12-13
_(client chamberSocket.ts + ChamberChat.tsx; server chamber_socket.py + chamber.py; deployed to NAS; 1.0.7 test APK; verified on iPad via Expo Go + Metro on GigaAI)_

**Goal:** When a user arms "something chaotic" and sends their next message,
the gold + 🌈🦄 rendering should reach EVERY client in the chamber — not just
the sender. Today it's local-only (the `isChaos` flag never leaves the phone).

**Root cause (verified):**
- Client `ChamberChat.tsx`: `isChaos` is pure local React state; wire send is
  `socketRef.current.send(text)` — bare string, no flag.
- Server `chamber.py` `_broadcast_chamber_message`: emits `{persona, color,
  emoji, is_bot, message, ts}` — **no chaos field exists in the protocol.**

**Plan (Option A — extend the wire protocol, backward compatible):**
- [ ] Client: `chamberSocket.ts` — extend send to carry `{text, is_chaos}`.
- [ ] Client: `ChamberChat.tsx` — send the armed flag on the wire; read
      `is_chaos` off incoming messages and render gold/🌈🦄/bold for others.
- [ ] Server: `chamber_socket.py` — chat handler accepts + passes the flag.
- [ ] Server: `chamber.py` — `_broadcast_chamber_message` echoes `is_chaos`
      + stores it in the history ring buffer (late-joiners see gold too).
- [ ] Deploy server change to NAS (the-storm container) + verify.
- [ ] Rebuild app (Android + iOS) — AFTER server is live.
- [ ] On-device verify: two devices, arm on one → gold on the other.
- [ ] Commit (focused message). Push only on Allen's explicit "push".

**Backward compat:** old clients ignore the extra field → plain message. No breakage.

---

## ✅ DONE #2: Stuck mantra — removed the trailing full stop (2026-12-13)
_`OpenGymLanding.tsx:137` — "...reset the 🥚." → "...reset the 🥚". tsc clean, live via Metro._

## ✅ DONE #3: History button subtitle (2026-12-13)
_`OpenGymLanding.tsx:81` — "Past workouts & notes" → "View or import past workouts". tsc clean, live via Metro._

## ✅ DONE #4: Chamber password placeholder (2026-12-13)
_`AppHeader.tsx:151` — placeholder "your password" → "password" (syncs with sign-in/Snake). tsc clean, live via Metro. Label stays "Password for <username>" (Allen's call 2026-12-13)._

## ✅ DONE #5: Sign In screen button guidance (2026-12-13)
_`SignInScreen.tsx` — new `isKnown` state from credStore.hasCredential. Register live / Sign In grayed by default; when username recognized on device → green "welcome back, sign in" (#22C55E), Sign In live / Register grayed. Password field untouched. tsc clean, live via Metro._

## ✅ DONE #6: Native PBKDF2 — fast sign-in (2026-12-13) — DEVICE-CONFIRMED
_Local Expo module `modules/pbkdf2/` (Kotlin javax.crypto.Mac + iOS CCKeyDerivationPBKDF), wired via requireOptionalNativeModule (null in Expo Go → pure-TS fallback). Allen confirmed on device: "super fast" (was 15s). Byte-identity gate 4/4 vs Node. Then upgraded to local module + 600k (see #8)._ 

## ✅ DONE #7: Android 1.0.8 test APK built + staged (2026-12-13)
_version 1.0.8 / versionCode 8. arm64-only per 2026-11-16 lesson: `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` → **31 MB**. Staged to NAS: /volume1/@home/HouseOfFrank/unguided-android-1.0.8-test.apk. Contains all 6 upgrades. Allen tested on Android — sign-in fast._

## ✅ DONE #8: PBKDF2 600k + upgrade-on-login migration (2026-12-13)
_`authLocal.ts`: ITERATIONS 210k → **600k** (OWASP PBKDF2-SHA256, verified vs cheatsheetseries 2026-12-13; old 210k was the SHA-512 number). Added `isValidStoredHash()` strict bounds (Claude #4). `credStore.upgradeIfOutdated()` re-hashes at 600k fresh salt in background after successful sign-in, keeps old hash on failure (Claude #5). `AuthContext.signIn` fires it post-commit, never gates entry. Old 210k vaults still verify (iters read from string). tsc clean, byte-identity 4/4. Rebuilt APK 31 MB, module + new code confirmed in bundle. Staged sha256 cfcb32216ae3f5208d12766c334ce8e4911334d60eb63df9727e7d07230f1996._

## ✅ DONE #9: 600k APK device-confirmed (2026-12-13)
_Allen: "yep. tested. legendary fast." Native PBKDF2 mission COMPLETE: 15s freeze → instant, security raised 210k → 600k, old vaults backward-compatible + background upgrade._

## ✅ DONE #10: Unified credential verification — one test, all callers (2026-12-13)
_New `src/authVerify.ts` = THE one canonical credential test (lesson: "one true codepath, many callers"). `verifyForSignIn` (local gate) + `verifyForServer` (server path) + `upgradeHashInBackground` + `persistServerCredential`. signIn + reauth rewired to call it; WWT10 + Backup/Restore already ride reauth so they inherit it. Chamber gets matching shape (`verifyForChamber`) but stays on its correct Storm-passphrase path (different secret/server). Conservative refactor — logic MOVED not invented. tsc clean, byte-identity 4/4. APK rebuilt 31 MB arm64, all 5 functions confirmed in bundle. Staged sha256 f16027c39825e5798417186bc7b7b3d46946d3a533cd5d30678a796f13279ed5._

## 🔄 NEXT UP #11: Allen to test authVerify APK (sign-in + WWT10 + backup/restore + chamber all still work) — then parked items queue or iOS production build

## 🅿️ PARKED (do not touch until their turn)
- History button — change the text
- Chamber form — "your password" capitalization
- Sign in / registered button — work on the date dials
- Capture username on Chamber sign-in
- Cherries don't render on iOS
- Pac-Man controls need help
- Top-10 leaderboard — compare stored vs device
- Pac-Man extra life after level 3 — ANSWERED: feature (arcade 10k→20k→40k), Allen to confirm keep/change
