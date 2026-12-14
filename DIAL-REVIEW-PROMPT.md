# Second-Opinion Request: Unguided "DialValue" Rolling Number Picker — Diagnosis Review

You are a senior React Native / iOS interaction engineer. I need a second opinion on my
diagnosis of a finicky custom "rolling dial" numeric picker, and your recommendations for
making it feel smooth — including whether a complete re-code is warranted.

## Context

- App: "Unguided" — Expo SDK 58, React Native 0.88.1, React 19.3.0. Android + iOS (tested
  hardest on iPad/iPhone via Expo Go and TestFlight).
- The dial is a hand-rolled vertical slot-reel selector (like an iOS time picker / slot machine):
  a column of absolutely-positioned digit rows moved by transform, with drag + fling inertia +
  snap-to-row, and wraparound at the ends.
- It is used in TWO places:
  1. **Timer config dials** — minutes/seconds (0–59) and rounds (1–99). These are the "happy path."
  2. **Date dials** — three dials side by side: Day (1–31), Month (1–12), **Year (2000–2099,
     being reduced to 2000–2030)**. These are the problem.
- The dials are a deliberate design choice (Allen's call) — they STAY. The goal is to make them
  smooth, not replace them with a calendar widget.

## The code (summarized; full source available on request)

### `dialMath.ts` — pure physics (unit-tested, Node `node:test`)
- `ROW_H = 44` px per row (date dials pass smaller: 34 md / 26 sm).
- `snapY(y, rowH)` — snap offset to nearest row boundary.
- `decayDistance(v0)` — fling coast distance via per-frame friction: `FRICTION = 0.72` per 16ms
  frame, stops at `STOP_V = 0.55` px/ms.
- `flingTarget(from, v, max, rowH)` — final value after a fling: coast distance → row delta,
  **capped at `MAX_STEPS = 8` rows**, then clamped to `[0, max]`. No wraparound on fling.
- `wrapIndex(idx, max)` — slot-style wrap for rendering.

### `DialValue.tsx` — the component (gesture → physics → `<View>` transform)
- **State:** `y` (strip top offset, px) in React state + `yRef`. Value derived as
  `clamp(round(-y / rowH), min, max)`.
- **Fully uncontrolled after mount:** the dial starts at the `value` prop but ignores prop changes
  afterward ("sibling dials share the same cfgDraft string, so syncing from the prop would snap a
  dial back when its sibling commits"). Parent reads the final value via an imperative ref
  (`getValue()`), OR via `onChange` — depending on call site.
- **PanResponder config:**
  - `onStartShouldSetPanResponder: () => true` — claims the touch on START, aggressively, so parent
    ScrollViews can't steal the drag.
  - `onMoveShouldSetPanResponderCapture: () => true`
  - `onPanResponderTerminationRequest: () => false` — never yield mid-gesture.
  - `onMoveShouldSetPanResponder: (_e, g) => |g.dy| > |g.dx| && |g.dy| > 4` — vertical-dominant
    movement past 4px engages the dial.
  - `onGrant` freezes `dragStartY` + `dragStartVal`.
  - `onMove` applies `dragStartY + g.dy` to state and calls `onChange` live (unbounded drag — no
    clamp on how far the finger can travel).
  - `onRelease`: if `|vy| > 0.5` px/ms → `onFling` (Animated.timing 420ms cubic-out to the
    pre-solved target, `useNativeDriver: false`, then `commit`); else snap to nearest row.
  - `onTerminate` (OS stole the gesture): **revert to the pre-gesture value** — cited as the fix
    for a past bug where "a 31/04 flick corrupted to 01/04."
- **Rendering:** a window of 5 rows (`o = -2..2`) around `centerIdx = round(-y/rowH)`, each wrapped
  into `[min, max]` via modular arithmetic; center row lit, off rows faded. `touchAction: "none"`
  style (web-only prop).

### `DateDials.tsx` — the date row
- Three `DialValue`s: Day `min=1 max=31`, Month `min=1 max=12`, **Year `min=2000 max=2099`**
  (→ 2000–2030 per new requirement). Sizes: md `rowH=34`, sm `rowH=26`; year well width 72/56px.
- Comment: "Year is a real 2000–2099 band (NOT a 2-digit ring) so the value can't wrap to garbage."

### `dialDate.ts` — calendar clamping
- `daysInMonth(y, m)`, `clampDate(y, m, d)` — clamps month 1–12, year 2000–2099, day to the real
  month length. Applied on SAVE, not during interaction.

### Call sites
- **TimerScreen:** every `<DialValue>` gets `onChange={() => {}}` (no-op). Values escape ONLY via
  the imperative `ref.getValue()` read at Confirm time. Dials are effectively write-only-to-ref.
- **EnterWorkoutScreen / PRsScreen:** date dials are wired `value={dateDay} onChange={setDateDay}`
  etc. (controlled-ish), inside a parent `<ScrollView>`. `clampDate` runs on save.

## Reported symptoms (from the user, on real iOS devices)

1. Dials are "finicky and not great, particularly on iOS."
2. They "get confused with the screen scroll" — the parent ScrollView and the dial fight over the
   same vertical touch.
3. "Weird thing where the year just skipped to 2099" — a single gesture jumping the year dial to
   the top of its range.
4. General lack of polish: no haptics, no detents, fling feels unpredictable.

## My diagnosis (please critique, confirm, refute, or extend)

1. **Year dial geometry is broken for a 100-value range.** `DialValue` was designed for small
   ranges (0–59). With `min=2000, max=2099`, the wrap band is 100 rows ≈ 2,600px, `flingTarget`
   caps at 8 rows, and **drag is completely unbounded** — one swipe can cross decades. No haptic
   feedback or detents means the user can't tell where they are. The 2099 jumps are structurally
   guaranteed, not a fluke. (Year range is being cut to 2000–2030, which helps but doesn't fix the
   unbounded-drag or no-detent problems.)
2. **Gesture race with parent ScrollView.** `onStartShouldSetPanResponder: () => true` claims the
   touch on start, but `onMoveShouldSetPanResponder` only engages past 4px vertical. On iOS the
   native scroll recognizer and the JS responder system race; the dial can twitch without moving,
   or the screen scrolls while the user thinks they're dialing. `touchAction: "none"` is web-only
   and does nothing native.
3. **Terminate reverts the whole gesture.** Any system-interrupted swipe (notification, edge
   gesture, scroll contention) discards ALL progress and snaps back — reads as "the dial randomly
   resets."
4. **Uncontrolled-after-mount is a correctness hazard.** Timer dials never sync state back
   (`onChange={() => {}}`, ref-only reads) — a remount loses input, and sibling/derived logic can't
   react live. Date dials ignore prop changes after mount, so a form reset doesn't move the dials.
5. **Fling animates on the JS thread** (`useNativeDriver: false`) because the animated value feeds
   React state — judder on busy screens makes the dial feel like it's fighting the finger.
6. **The pure physics (`dialMath.ts`) is sound** — friction decay + snap + step cap is the right
   model and it's unit-tested. The problems are in the component wiring (responder ownership,
   unbounded drag on large ranges, no haptics, state-sync decisions), not the math.

## My proposed fixes (ranked; critique these too)

**A. Quick wins (keep the dial, add guardrails):**
1. Year dial: cut range to 2000–2030 (already decided) AND cap fling travel relative to range
   (e.g. ≤10% of band) so a flick can't cross more than a few years.
2. Bound the drag on large ranges: clamp drag offset to ±N rows from the grab point during the
   gesture, so no single swipe traverses a century.
3. Haptic tick per row crossing (`Haptics.impactAsync` / iOS impact feedback) — makes the dial feel
   deliberate and gives positional confidence.
4. Terminate → commit-nearest-row instead of revert-to-start.

**B. Structural gesture fix:**
5. Larger invisible touch pad around each dial (±8px) so edge-touches aren't ambiguous; tune the
   move threshold; possibly a scroll-aware container that only yields vertical scroll when the touch
   starts outside the dials.

**C. Full re-code (on the table):**
6. Rebuild the dial on a modern foundation — e.g. `react-native-reanimated` + `react-native-gesture-
   handler` (Gesture.Tap/Gesture.Pan with `activeOffsetY`, worklets on the UI thread) instead of
   PanResponder + Animated. Native-driver fling, gesture competition handled properly, haptics in
   worklets. OR a hybrid: keep the visual, replace the gesture/physics layer.

## Questions for you

1. Is my diagnosis correct? Which points are right, wrong, or incomplete?
2. Am I missing a root cause for the iOS scroll-conflict or the 2099 jumps?
3. For the gesture layer: is PanResponder fundamentally the wrong tool here in RN 0.88, or can it be
   made to work? Is reanimated + gesture-handler the right re-code target?
4. For the year dial specifically (now 2000–2030, 31 values): what's the best interaction model —
   bounded drag, reduced fling, haptic detents, or something else?
5. Is a full re-code justified, or do the quick wins (A) + gesture fix (B) get to "smooth"?
6. Any iOS-specific pitfalls I haven't accounted for (responder negotiation, native-driver
   limitations, haptic APIs on Expo Go vs TestFlight builds)?

Please be blunt. I'd rather have my diagnosis torn apart than have it confirmed politely.
