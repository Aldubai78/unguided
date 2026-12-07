# Prompt for Claude — FreakConfirm Four-Dots Bug

**Context:** I'm working on an Expo/React Native app (Expo SDK 54, RN 0.81.5, TypeScript, expo-sqlite). The component in question is `FreakConfirm.tsx` — a reusable "are you sure?" confirmation modal with two modes:
1. **Two-tap arm-and-strike** (destructive actions)
2. **Password mode** (secure text input + submit button)

There are two rendering paths:
- **Non-inline:** uses `<Modal>` + `KeyboardAvoidingView` (behavior="padding")
- **Inline:** used when a `<Modal>` is already open (iOS can't nest Modals). Renders as an absolutely-positioned `View` overlay inside the parent modal's content tree.

## The Bug

I was fixing the **leaderboard password form** (the "Worldwide Top 10" modal → UPDATE button → password form). The problem: the inline password form sat dead-center and the Android keyboard buried the input field + buttons.

### What I changed (v1.0.4-pos)

In the **inline** branch, I added a `KeyboardAvoidingView` wrapper with `behavior="position"`:

```tsx
if (inline) {
  if (!visible) return null;
  return (
    <KeyboardAvoidingView
      style={styles.kavInline}
      behavior="position"
      keyboardVerticalOffset={Platform.OS === "android" ? 60 : 100}
    >
      {cardContent}
    </KeyboardAvoidingView>
  );
}
```

And the styles:
```tsx
kavInline: { ...StyleSheet.absoluteFill, justifyContent: "center", alignItems: "center" },
overlayInline: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,.62)", justifyContent: "center", alignItems: "center", padding: 28 },
```

The `cardContent` is the same in both paths — a `View` (the card) with an emoji, title, body text, and then either:
- Password mode: label + `TextInput` + button row (Cancel / Update)
- Multi-password mode: multiple label + `TextInput` pairs + button row

### The Result

**The keyboard lifting works** — the form moves up when the keyboard appears and returns to center when it dismisses. ✅

**But the form now renders as four colored dots** (blue/dark/brown blobs) instead of the card with the input field, label, and buttons. ❌

The dots are NOT avatar images. They ARE the form card — it's rendering as four small colored circles instead of a full card with text and input.

### What I think is happening

I suspect the `behavior="position"` on the `KeyboardAvoidingView` is **collapsing the card's layout**. When the keyboard appears, the KAV translates the content up, but something about the `position` behavior is breaking the internal layout of the card — maybe the card's height/width is collapsing to zero, and only the rounded corners (the dots) are showing.

Alternatively, the `absoluteFill` on the KAV + the `absoluteFill` on the overlay might be conflicting, causing the card to render at a tiny size.

### Questions for Claude

1. **What do you think is causing the card to render as four dots instead of the full card?** Is it the `behavior="position"` on the KAV, the `absoluteFill` styles, or something else?

2. **Is `behavior="position"` the right choice for an inline overlay that's inside a parent modal?** The non-inline path uses `behavior="padding"` inside a `<Modal>`. The inline path is a `View` inside the parent modal's content tree. Should I be using a different KAV strategy?

3. **What's the correct way to lift a card above the keyboard when it's an inline View (not a Modal)?** The constraint is: iOS can't nest `<Modal>` over a `<Modal>`, so the inline path must be a `View`. How do I get the keyboard to lift the card without breaking the layout?

4. **Any other approaches I should consider?** (e.g., using `keyboardShouldPersistTaps`, or a different animation strategy, or restructuring the component?)

### Current File

The full `FreakConfirm.tsx` is attached below. Focus on the inline branch (lines ~320-340) and the styles.
