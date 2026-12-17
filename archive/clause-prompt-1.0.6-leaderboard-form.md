# Help: Center + auto-lift a password form inside a React Native `<Modal>` (Android)

We have a working solution. We have already tried it three times and cannot get it to
render correctly. We need your help to make it actually work on a **specific, real
form** (the "Top 10 leaderboard" form). Below is the exact code, the target behavior,
and what we've already tried.

## Stack
- React Native 0.7x, TypeScript
- **Android is the platform that must be fixed** (the reference form already works on iOS).
- No third-party keyboard library. Only `react-native` built-ins: `Modal`,
  `KeyboardAvoidingView`, `TextInput`, `View`, `StyleSheet`, `Animated`, etc.

## The component we're fighting: `FreakConfirm.tsx`
`FreakConfirm` is a generic confirm/password dialog. In "password" mode it shows:
a label, **one `<TextInput secureTextEntry autoFocus />`**, and two buttons (cancel /
submit). It is rendered two completely different ways depending on the `inline` prop:

- **`inline={false}` (default) → the "Chamber" path.** Wraps the card in a real
  `<Modal>`. **This one is CORRECT and is our reference.**
- **`inline={true}` → the "leaderboard" path.** Renders a plain absolutely-positioned
  `<View>` (NOT a `<Modal>`) inside the caller's already-open modal. **This is the broken one.**

We use `inline={true}` for the leaderboard because on iOS a second native `<Modal>`
presented over an open one is a silent no-op — so an inline overlay View is required
for cross-platform. (On Android the `<Modal>` path works fine, which is why Chamber
works on both platforms.)

## TARGET behavior (the Chamber form already does this — we must match it on the leaderboard form)
1. When the form opens (before any field is focused), the card sits **dead-center on
   the screen**. The user can just tap **Cancel**.
2. When the user taps the password **text box**, the soft keyboard pops up and the
   whole card **moves up** so the card + keyboard are both fully visible.
3. When the keyboard is dismissed (back / outside tap), the card **drops back to center**.

The Chamber form does all three on Android. The leaderboard form does not.

## Why this is subtle (the core insight)
The leaderboard `<Modal>` is **not full-screen** — it's a centered, ~76%-height card
(`modalBack` → `modalBody`). The inline form is positioned `absolute` relative to that
**small** parent card, NOT the screen. So:

- The form's `KeyboardAvoidingView` only "sees" the height available inside that small
  parent card. It has almost no room to shift the card up.
- The parent `modalBody` has a huge `paddingTop` to push the leaderboard down the
  screen, and it is **not a flex column** — so when the keyboard shrinks the available
  space, the parent does not re-center its content.
- Result: the card ends up rendered **below the bottom of the screen** and is **fully
  covered by the keyboard** (or sits pinned high with no room to move — depending on
  the KAV nesting). None of our three attempts produced the centered-then-lifts behavior.

## Code — THE BROKEN FORM (leaderboard, `inline={true}`)

### `WWT10Overlay.tsx` — the leaderboard modal + where the inline form is mounted
```tsx
// Leaderboard modal. NOTE: this Modal is a centered ~76%-height card, NOT full-screen.
<Modal visible={modalOpen} transparent animationType="fade"
       onRequestClose={() => { setModalOpen(false); onClose?.(); }}>
  <View style={styles.modalBack}>
    <View style={styles.modalBody}>
      <Text style={styles.modalTitle}>{isPacman ? "🟡 Pac-Man World Wide" : "🐍 World Wide Top 10"}</Text>
      <Text style={styles.modalSub}>LEADERBOARD · ...</Text>

      <View style={styles.list}>
        {/* 10 rows of rank / name / score */}
      </View>

      <TouchableOpacity style={[styles.updateBtn, ...]} onPress={handleUpdate}>
        <Text style={styles.updateText}>{submitting ? "SYNCING…" : "UPDATE"}</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.closeBtn} onPress={() => { setModalOpen(false); onClose?.(); }}>
        <Text style={styles.closeText}>CLOSE</Text>
      </TouchableOpacity>

      {/* The broken inline password form — a child of the small modalBody, NOT the screen. */}
      <FreakConfirm handle={setConfirm} inline />
    </View>
  </View>
</Modal>
```
```tsx
// WWT10Overlay styles (the small, centered parent — NOT full-screen)
modalBack:  { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "center", alignItems: "center", padding: 20 },
modalBody:  { width: "100%", maxWidth: 420, maxHeight: "76%", minHeight: 360,
              backgroundColor: C.panel, borderRadius: 24, padding: 22, paddingTop: 84,  // <-- big top padding pushes board down
              alignItems: "center" },           // <-- NOT a flex column, so no re-centering
```

### `FreakConfirm.tsx` — the two render paths
```tsx
// password field (both paths): autoFocus is ON by default
<TextInput
  style={styles.pwInput}
  value={pwValue}
  onChangeText={setPwValue}
  secureTextEntry
  autoFocus
  placeholder={pwPlaceholder}
  placeholderTextColor="#5a6b82"
  testID="freak-pw-input"
  onSubmitEditing={onPwSubmit}
/>

// cardInner = <Animated.View style={styles.card}>{...label / TextInput / buttons...}</Animated.View>
// styles.card: { width: "100%", maxWidth: 380, ... padding: 22, alignItems: "center" }

// ===== PATH A — `inline={true}` (leaderboard, BROKEN) =====
// Current 1.0.5 attempt: KAV outer, absoluteFill centered View inner.
// -> renders at the BOTTOM of the screen, fully covered by the keyboard.
if (inline) {
  return visible ? (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={0}>
      <View style={styles.overlayInline} pointerEvents="auto">
        {cardInner}
      </View>
    </KeyboardAvoidingView>
  ) : null;
}

// styles for the inline path
overlayInline: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,.62)",
                 justifyContent: "center", alignItems: "center", padding: 28 },

// ===== PATH B — default `inline={false}` (Chamber, WORKS — our reference) =====
return (
  <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
    {/* Real <Modal> = full-screen window on Android -> KAV has room -> centered, lifts on keyboard */}
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={0}>
      <View style={styles.overlay} pointerEvents={visible ? "auto" : "none"}>
        {cardInner}
      </View>
    </KeyboardAvoidingView>
  </Modal>
);

// styles for the Modal path (NOTE: flex:1, NOT absoluteFill — it fills a real full-screen Modal)
overlay: { flex: 1, backgroundColor: "rgba(0,0,0,.62)",
           justifyContent: "center", alignItems: "center", padding: 28 },
```

## What we've already tried (all three, in order) — so you don't repeat them
1. **v1.0.4 — KAV *inside* an `absoluteFill` root:**
   `<View absoluteFill><KeyboardAvoidingView flex:1>{card}</KeyboardAvoidingView></View>`
   -> stopped the "card jumps to the top" symptom but the card was **pinned high** on
   screen at all times (no longer centered; no longer moved like Chamber).
2. **v1.0.5 — KAV *outside*, `absoluteFill` centered View *inside* (the "mirror Chamber" fix):**
   `<KeyboardAvoidingView flex:1><View absoluteFill centered>{card}</View></KeyboardAvoidingView>`
   -> the card now appears **out the bottom of the screen and is fully covered by the keyboard**.
3. **(Earlier, pre-1.0.4) — KAV on the outer root with no `absoluteFill`:** broke the
   card's centering / layout (the original reason attempt 1 was made).

We strongly suspect the real problem is **structural, not just KAV nesting**: because
the inline form is `absolute`-positioned inside a **small, centered, non-flex parent
card** (`modalBody`, ~76% height, big `paddingTop`), its `KeyboardAvoidingView` has
nowhere to shift the card, and the parent never re-centers when the keyboard shrinks
the available space. The Chamber form avoids all of this simply because its
`<Modal>` is a **full-screen** window.

## What we want from you
Please make the **leaderboard form (`inline={true}`) behave exactly like the Chamber
form** on Android: centered by default (tap Cancel), lifts when the password field is
tapped, drops back to center when the keyboard is dismissed — and stay correct when the
keyboard shows/hides.

Suggested direction (your call — anything that works):
- Make the inline overlay behave like a **full-screen window** rather than a child of the
  small `modalBody` (e.g., render it as a sibling that covers the whole `modalBack`, or
  `position: "absolute"` relative to the full-screen ancestor, so the KAV has real room
  to shift the card).
- And/or make the parent re-center on keyboard change (e.g., turn the relevant container
  into a flex column, or key the form on `keyboardDidShow`/`keyboardDidHide` to re-anchor it).
- Keep `inline={true}` cross-platform-safe (no second native `<Modal>` on iOS).
- Keep `autoFocus` working (so the keyboard pops on open, as it does today) OR deliberately
  remove it if it fights the centering — just make the final behavior match the target.

Deliver the concrete diff (which file, which lines) and a one-line explanation of *why*
it fixes the bottom-of-screen/keyboard-cover issue. If you think a different approach is
cleaner than the two options above, propose it — but the acceptance test is the three-point
target behavior on the leaderboard form, verified on Android.

## Acceptance test (must pass on Android)
1. Open leaderboard → tap UPDATE → form is **centered** (Cancel fully visible/tappable).
2. Tap the password box → keyboard pops → card **lifts** so card + keyboard both visible.
3. Dismiss keyboard → card **returns to center**.
(Also confirm the Chamber form still works unchanged, and iOS still builds.)
