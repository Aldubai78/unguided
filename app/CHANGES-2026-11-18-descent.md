# Mission Brief: Chamber Descent Overlay

**Date:** 2026-11-18
**Goal:** Replace the silent wait between the password modal and the Chamber lobby with an animated "descent" sequence — themed messages that sell the entry ritual.

---

## Current Flow (the problem)

```
Tap 🚀 Chamber
  → ping server (up to 10s)
  → password modal (FreakConfirm)
  → [SILENT WAIT: reauth + navigation]  ← user sees nothing
  → ChamberLanding mounts ("Opening the chamber…" spinner)
```

The silent wait between password → lobby can take 1–3s (reauth round-trip + first REST fetch). No feedback. Feels broken.

## Target Flow

```
Tap 🚀 Chamber
  → ping server (up to 10s)
  → password modal (FreakConfirm)
  → [DESCENT OVERLAY]
      🚀 Heading down to the chamber...
      🚀 Knocking the secret knock... *knock knock knock*
      🚀 Showing the secret hand signal... 🤙
      🚀 Singing the secret passphrase... 🎵
      (holds until reauth completes)
      SUCCESS: 🚀 Welcome to the Chamber of Chaos → lobby appears
      FAIL:    🚫 Returning you to reality... → back to previous screen
```

---

## Step 1: Create `ChamberEntryOverlay` component

**File:** `app/components/ChamberEntryOverlay.tsx`

A new modal component, same pattern as `FreakConfirm` and `EggToast` (forwardRef + imperative handle).

**API:**
```tsx
interface ChamberEntryHandle {
  open(): Promise<void>; // plays the sequence, resolves when reauth is done
}

// Props
{
  handle: (h: ChamberEntryHandle) => void;
  onReauth: () => Promise<boolean>; // AppHeader passes reauth
}
```

**Behavior:**
- `open()` shows the modal (fullscreen, dark bg `#0a0a0a`)
- Cycles through 4 messages, each ~600ms:
  1. "Heading down to the chamber..." (🚀)
  2. "Knocking the secret knock..." (*knock knock knock* — maybe a subtle scale pulse)
  3. "Showing the secret hand signal..." (🤙)
  4. "Singing the secret passphrase..." (🎵)
- After message 4, calls `onReauth()` — the overlay **holds** on "Singing the secret passphrase..." until the promise resolves
- On success: shows "Welcome to the Chamber of Chaos" flash (800ms), then hides modal and resolves
- On failure: shows "Returning you to reality..." (🚫, 800ms), then hides modal and resolves (AppHeader's existing error handling takes over)

**Animation (per message):**
- **In:** opacity 0→1 + translateY 20→0 (300ms ease-out)
- **Hold:** 300ms
- **Out:** opacity 1→0 + translateY 0→-10 (200ms ease-in)
- Use `Animated` (React Native built-in) — no external library

**Visual:**
- Fullscreen modal, dark bg
- Message centered, large text (fontSize 22, fontWeight 700, color accentSoft)
- Small subtitle line below (fontSize 14, color muted) for the flavor text (*knock knock knock*, etc.)
- A subtle pulsing 🚀 or glow behind the text (optional, keep simple)

---

## Step 2: Wire into `AppHeader.tsx`

**File:** `app/components/AppHeader.tsx`

Changes to `onChamberTap`:

```
BEFORE:
  password modal → reauth → navigate

AFTER:
  password modal → descent overlay (which calls reauth internally) → navigate
```

Specifically:
1. Import `ChamberEntryOverlay` and add state: `const [descent, setDescent] = useState<ChamberEntryHandle | null>(null);`
2. Render `<ChamberEntryOverlay handle={setDescent} onReauth={...} />` next to the existing `FreakConfirm` and `EggToast`
3. In `onChamberTap`, after the password modal resolves:
   - Instead of calling `reauth()` directly, call `descent.open()`
   - `descent.open()` internally calls `reauth()` (passed via `onReauth` prop)
   - When `descent.open()` resolves, navigate to Chamber
4. `chamberBusy` stays true for the entire overlay duration (button stays dimmed)

---

## Step 3: Update `tsconfig.json` if needed

The new file should be picked up automatically (it's in `components/`). No changes needed unless the tsconfig excludes `components/` (it doesn't).

---

## Step 4: Verify

1. `npx tsc --noEmit` — clean
2. Build APK: `cd app && JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`
3. Copy to `shipped/unguided-android-latest.apk`
4. Copy to `the-storm/static/app/unguided-android-latest.apk`
5. Test on phone: tap Chamber → enter password → watch the descent sequence → land in lobby

---

## Files touched

| File | Action |
|------|--------|
| `app/components/ChamberEntryOverlay.tsx` | **CREATE** — new overlay component |
| `app/components/AppHeader.tsx` | **EDIT** — wire in overlay, reflow `onChamberTap` |

No other files. No server changes. No new dependencies.

## What does NOT change

- The password modal (FreakConfirm) — unchanged
- The lobby (ChamberLanding) — unchanged
- The reauth logic — unchanged (just called from inside the overlay now)
- The ping/offline toast — unchanged (still fires before the password modal)
- Error handling — unchanged (if reauth fails, overlay fades out, user stays put)

## Open questions (answer before I start)

1. **Messages final?** My list:
   - "Heading down to the chamber..."
   - "Knocking the secret knock..." *knock knock knock*
   - "Showing the secret hand signal..." 🤙
   - "Singing the secret passphrase..." 🎵
   
   Want to add/remove/change any?

2. **Timing:** ~600ms per message (~2.4s total before reauth starts). Too fast/slow?

3. **The "Welcome" flash:** Show "Welcome to the Chamber of Chaos" for 800ms before the overlay lifts? Or just cut straight to the lobby?

4. **The fail message:** "Returning you to reality..." — good wording? Or something else? ("The chamber rejects you...", "Wrong passphrase. Back to the surface...", "Access denied. You've been seen.")
