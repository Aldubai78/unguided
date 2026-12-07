# MISSION BRIEF — Fix leaderboard password-form keyboard layout
**Date:** 2026-12-05 · **Project:** Unguided (OpenGym) · **Source:** Claude (design) → Doug (implement)
**Version rule:** ship as **1.0.4** (versionCode 4). Do NOT advance past 1.0.4 until the form works on-device.
**Backup dir:** `app/dougs_backups/` (back up BOTH files before editing — non-negotiable).

---

## Objective
Make the **inline** leaderboard password form behave **exactly** like the Chamber password form:
1. Open → card **dead-center** in the window (Cancel tappable).
2. Tap password field → keyboard rises → card **lifts** (card + keyboard both visible).
3. Dismiss keyboard (tap backdrop / hide / back) → card **returns to center**.
Works on **Android + iOS**, **inside** the already-open leaderboard `<Modal>` (no 2nd native modal on iOS), **no new deps**, two-step/two-mode logic intact.

## Root cause (confirmed)
RN `KeyboardAvoidingView` derives its keyboard padding from its **own parent-relative `onLayout` frame** → math is only correct when the KAV starts at y=0 and fills the whole window. Chamber's KAV gets that for free (root of a full-screen `statusBarTranslucent` `<Modal>`). The inline KAV's parent was too small / mis-framed → card landed under the keyboard. Fix = give the inline KAV the same full-window frame.

---

## Files to change (2)
1. `app/components/FreakConfirm.tsx`
2. `app/components/WWT10Overlay.tsx`

**Blast radius (verified):** `FreakConfirm` is imported by **10+ files** — `AppHeader`, `ProfileScreen`, `TimerScreen`, `SnakeScreen`, `PRsScreen` (×2), `CalculatorScreen`, `HistoryScreen` (×2), `EnterWorkoutScreen`, `WWT10Overlay`. **Only `WWT10Overlay` uses `inline` mode.** The other 9 use **modal mode**. Claude's fix touches the **shared modal path** (backdrop `View`→`Pressable`, `onStartShouldSetResponder` on the card, new `Pressable` import) → those 9 need a quick regression check (they should only *gain* backdrop-tap-dismiss, not lose layout).

### The exact changes (from Claude — do NOT deviate from his code)
**FreakConfirm.tsx:**
- New import: `Pressable`, `Keyboard`.
- `cardInner` (the `Animated.View`) gets `onStartShouldSetResponder={() => true}` — swallow taps on blank card areas so only the backdrop dismisses the keyboard; buttons/inputs still win (deeper responder).
- Replace the separate inline/modal `return` blocks with **ONE shared `layer`**:
  ```
  <KeyboardAvoidingView style={inline ? styles.kavInline : styles.kavModal}
      behavior="padding" keyboardVerticalOffset={0}
      pointerEvents={visible ? "auto" : "none"}>
    <Pressable style={styles.overlay} onPress={Keyboard.dismiss}
        accessible={false} testID="freak-backdrop">
      {cardInner}
    </Pressable>
  </KeyboardAvoidingView>
  ```
  - inline → returns `visible ? layer : null` (no `<Modal>` wrapper).
  - modal → `<Modal visible transparent animationType="fade" statusBarTranslucent>{layer}</Modal>`.
- Styles: **remove** `overlayInline`; add
  - `kavModal: { flex: 1 }`
  - `kavInline: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }`
  - `overlay: { flex: 1, backgroundColor: "rgba(0,0,0,.62)", justifyContent: "center", alignItems: "center", padding: 28 }` (single overlay style, used by both modes).

**WWT10Overlay.tsx:**
- Leaderboard `<Modal>`: **add `statusBarTranslucent`**.
- Move `<FreakConfirm handle={setConfirm} inline />` **OUT of `modalBack`** → **direct child of `<Modal>`, a SIBLING of `modalBack`, rendered LAST** (so it paints on top). This is the load-bearing placement — do not nest it.

> Use the complete files Claude provided (sections 3 & 4 of the response) as the source of truth. Paste them verbatim; do not "improve" or re-format.

---

## Execution order
1. **Backup:** `cp app/components/FreakConfirm.tsx app/components/WWT10Overlay.tsx app/dougs_backups/` (verify both exist first).
2. **Apply** the two files (paste Claude's complete code).
3. **Typecheck / lint** the app (catch TS errors from the `Pressable`/`Keyboard` imports, the removed `overlayInline` style, the responder props) before building.
4. **Build** the Android APK (1.0.4, versionCode 4).
5. **On-device test** (below).
6. **Deploy** to NAS `the-storm/static/app/` via `cat | ssh` (scp is broken) → **sha256 MATCH** check.
7. **Do NOT push / ship / bump version past 1.0.4** until the on-device test passes.

---

## On-device test (the gate)
**Leaderboard form (Android first):**
- [ ] Open leaderboard → UPDATE → form **dead-center**, Cancel tappable.
- [ ] Tap password field → keyboard rises → card **lifts**, fully above keyboard.
- [ ] Dismiss keyboard (tap backdrop / hide key / back) → card **returns to center**.
- [ ] Submit → UPDATE goes to **SYNCING…** and back. Cancel resolves the promise.

**Chamber form regression (target = `AppHeader.tsx`, NOT `ChamberEntryOverlay`):**
- [ ] Chamber password form still opens centered, lifts, returns to center.
- [ ] (If reachable) the taller **multi-password** card still clears the keyboard.

**Other modal-mode FreakConfirm users (quick regression, 10+ screens share this path):**
- [ ] Spot-check at least one confirm dialog (e.g. a delete/import confirm) still centers and its buttons still fire. The new backdrop `Pressable` should only *add* tap-outside-dismiss, not break layout.

**Debug if still broken:** temporarily set `backgroundColor: "red"` on `kavInline` → it must cover the whole screen incl. status bar. If it doesn't, `<FreakConfirm inline />` was nested back inside a container — fix the placement, remove the red.

**iOS:** CANNOT be device-tested in this session (Android + WSL only). Mark **iOS = untested**; re-test whenever an iOS device is available. The `statusBarTranslucent` prop is iOS-ignored, so the only iOS risk is the responder/Pressable changes, which are additive.

---

## Known risks / gaps
- **iOS untested** (no device here).
- **Shared modal path changed** → 9 other screens touch it; regression is low-risk but must be verified.
- **Inline placement is fragile** — must stay a direct child of `<Modal>`; the red-`kavInline` check is the guard.
- **Android status bar** now under the dim backdrop (visual only, per Claude).

## Definition of done
All on-device Android checks pass + Chamber + one other FreakConfirm screen verified + sha256 MATCH on NAS deploy. Ship as 1.0.4. iOS deferred (flagged).
