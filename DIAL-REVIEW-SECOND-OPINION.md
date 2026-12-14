# Second Opinion: Unguided `DialValue` Rolling Dial — Diagnosis Review

**Reviewer:** senior RN/iOS interaction engineer (second opinion)
**Date:** 2026-12-14
**Scope:** `DialValue.tsx`, `dialMath.ts`, `dialDate.ts`, `DateDials.tsx` + call sites in
`TimerScreen.tsx`, `EnterWorkoutScreen.tsx`, `PRsScreen.tsx`. RN 0.88.1 / Expo SDK 58 / React 19.3.
**Verdict up front:** The diagnosis is directionally right on the big themes (JS-thread gesture
negotiation, unbounded drag, uncontrolled-after-mount hazards) but **misses the single most
important bug in the component**: the fling animation is bound to nothing and literally does not
animate the UI. It also mis-attributes the 2099 jumps to fling (fling is capped at 8 rows — the
jumps come from unbounded *drag* + wrap + live clamped `onChange`). A full app-level re-code is
NOT justified; a contained rewrite of `DialValue` internals on gesture-handler + reanimated IS
justified, because two of the "quick wins" cannot fix the actual failure modes.

---

## Q1. Is the diagnosis correct?

### Point 1 — "Year geometry broken for 100-value range; 2099 jumps structurally guaranteed"
**Half right, wrong mechanism.**

- ✅ Correct: drag is completely unbounded (`onPanResponderMove` applies `dragStartY + g.dy` with
  no clamp), there are no detents/haptics, and a 100-row band (~2,600px at rowH=26–34) is hostile
  to a 1:1 drag model.
- ❌ **Wrong: fling is NOT the vector for the 2099 jump.** `flingTarget` caps travel at
  `MAX_STEPS = 8` rows (`dialMath.ts`), so a single flick from 2000 cannot reach 2099 — max is
  2008. The file header comment claiming "one flick covers 10-30+ steps" is stale and contradicts
  the code; trust the code.
- ✅ The real 2099 mechanism (which the prompt gestures at but doesn't nail): **unbounded drag +
  live clamped `onChange` + wrap-around in `commit`.** During drag, `onChange` fires every frame
  with `clamp(round(-y/rowH), min, max)` — so dragging up from 2000 fires `onChange(2099)` the
  instant the strip passes the top, *while the finger is still down*. On release, `commit` wraps
  `y` modulo the band (`while (wrapped > hi) wrapped -= count*rowH`), so a long slow drag that
  crosses ~100 rows lands the value back at the far end — i.e. 2099 is a *legitimate commit
  result*, not a glitch. The parent state (`setDateYear`) is also mutated live mid-gesture, so any
  code reading `dateYear` during the drag sees 2099.
- ⚠️ **Important correction to the proposed fix:** cutting the range to 2000–2030 does NOT remove
  the wrap hazard — it makes it *worse per-gesture*: 31 values means a drag of just 31 rows (one
  confident swipe at rowH=26) wraps 2030→2000. For a year, wraparound is almost certainly wrong
  UX; you want **hard bounds with rubber-band**, not a slot ring. Also note the range is hardcoded
  in **three** places that must all change: `DateDials.tsx` (`max={2099}`), `dialDate.ts`
  (`clampDate` clamps to 2099), and comments. Miss one and you get dial/clamp disagreement.

### Point 2 — "Gesture race with parent ScrollView; touchAction is web-only"
**Right instinct, imprecise mechanism. And the code doesn't do what its comments claim.**

- ✅ Correct: `touchAction: "none"` is web-only and does nothing on iOS. Correct that iOS users
  report scroll/dial fighting.
- ❌ **The claimed 4px "engage threshold" is dead code.** `onStartShouldSetPanResponder: () => true`
  makes the dial the JS responder **at touch-start**, before any movement. `onMoveShouldSet…`
  (and its `|dy| > 4` vertical-dominance filter) only ever runs for a view that is *not yet* the
  responder — it never gets a chance here. So the actual behavior is "dial swallows every touch
  that begins on its surface," not "engages past 4px." Any tuning plan built around that threshold
  is tuning a no-op.
- ⚠️ The race that actually matters on iOS: **PanResponder's `onStartShouldSet` runs on the JS
  thread.** iOS `UIScrollView` pan tracking runs natively on the UI thread. When the JS thread is
  busy (and this component hammers it — see Q2/missed bug #1: a full React re-render per move
  event), the touch dispatch to JS is delayed, the native scroll view has already begun tracking,
  and the dial either twitches, loses, or wins late. That's the "confused with screen scroll"
  symptom. It's not a mysterious OS quirk; it's an architecture consequence of JS-thread gesture
  negotiation.
- Context check: the TimerScreen dials live in a full-screen **overlay sheet**, not inside the
  ScrollView — so the scroll-conflict complaint is overwhelmingly about the **date dials** inside
  `EnterWorkoutScreen`/`PRsScreen` ScrollViews. That matches "timer dials are the happy path."
  Any fix should be validated primarily against the date-dial screens.

### Point 3 — "Terminate reverts the whole gesture; reads as random reset"
**Mechanism confirmed, proposed fix questionable.**

- ✅ Code confirmed: `onPanResponderTerminate` reverts to `dragStartVal` and fires
  `onChange(dragStartVal)`. Any stolen gesture (iOS edge swipe, notification, scroll contention)
  discards all progress. On iOS `onPanResponderTerminationRequest: () => false` does **not**
  reliably prevent termination — the system can still take the gesture; the flag mostly works on
  Android. So terminations will keep happening.
- ⚠️ But "commit-nearest-row on terminate" is the wrong cure. Committing a value the user never
  finished selecting is how you get *silent* data corruption (the very 31/04→01/04 class of bug
  they patched). The revert is defensible; the problem is terminations happening at all. The fix
  is to prevent contention (gesture-handler `activeOffsetY` + simultaneous-with-parent-scroll, or
  disabling parent scroll while a dial is engaged), not to paper over termination with a commit.
  If you do commit on terminate, at minimum commit the **last snapped row**, not an arbitrary
  in-flight position.

### Point 4 — "Uncontrolled-after-mount is a correctness hazard"
**Correct, and the stated justification is weak.**

- ✅ Confirmed in code: `value` is only read at mount (`useState(-value * rowH)`); prop changes
  are ignored thereafter. Timer dials use `onChange={() => {}}` + ref-only reads; date dials pass
  `value`/`onChange` but the component ignores `value` after mount. A form reset, a sibling-driven
  state change, or a remount will not move the dials.
- The comment ("sibling dials share the same cfgDraft string, so syncing from the prop would snap
  a dial back") describes a *symptom of a bad data flow*, not a reason to make the component
  uncontrolled. The standard pattern — internal drag state, sync from prop only when the prop
  changes *externally* (compare-and-set against last emitted value) — solves it properly.
- Additional consequence they didn't mention: on TimerScreen the config sheet is conditionally
  rendered (`showConfig && …`), so dials **unmount on close and remount on reopen**, resetting to
  `cfgDraft` values. If a user dials, cancels, reopens, their work is gone. That may be intended
  ("Confirm only saves") but it should be a decision, not an accident.
- Fragility they didn't mention: the `PanResponder` is created once via `useRef(...).current`, so
  it captures the **first** `commit`/`onFling` closures — including `min`, `max`, `rowH`, and
  `onChange`. It happens to work today because those are constant per mount, but any dynamic
  `max` (e.g., shrinking the year range at runtime) will silently use stale bounds. This is a
  loaded gun.

### Point 5 — "Fling animates on the JS thread (useNativeDriver: false)"
**Right, but it's the least of the fling's problems — see Missed Bug #1. The fling doesn't
animate at all.**

### Point 6 — "dialMath.ts is sound"
**Mostly right, with caveats.**

- ✅ The friction-decay model, snap, and step cap are reasonable and unit-tested.
- ⚠️ `MAX_STEPS = 8` is a blunt instrument: it's the same cap whether the band is 60 rows or 31,
  and it's applied *before* clamping, so flings near the band edge waste travel. A
  velocity-scaled, range-relative cap is better (see Q4).
- ⚠️ `wrapIndex(idx, max)` uses `max + 1` as the modulus while the component uses
  `max - min + 1` — inconsistent for `min = 1` dials. It appears to be dead code (the component
  wraps inline); delete it or fix it, don't leave a trap.
- ⚠️ Stale comments throughout the header ("10-30+ steps", "wraparound 0<->max loop") contradict
  the actual capped/clamped behavior. Comments that lie are worse than no comments in a component
  that's already caused one debugging cycle.

---

## Q2. Missed root causes (the important part)

### Missed Bug #1 — THE fling animation is bound to nothing. It does not animate the UI. 🚨
In `onFling`:

```ts
const a = new Animated.Value(yRef.current);
animRef.current = a;
Animated.timing(a, { toValue: finalY, duration: 420, ... }).start(() => {
  animatingRef.current = false;
  commit(finalY);
});
```

`a` is a fresh `Animated.Value` that is **never attached to any component** — no `Animated.View`,
no `useAnimatedStyle`, no `listener`, no `setNativeProps`. The rendered rows use React state `y`
(`translateY: y + idx * rowH`), which nothing updates during those 420ms. **Observed behavior:
user flicks → strip sits frozen for 420ms → then teleports to the final position.** That single
bug explains "fling feels unpredictable," "dial fights the finger," and a chunk of "finicky on
iOS" better than any of the diagnosed causes. It also means the diagnosis's point 5 (JS-thread
judder) is describing a symptom of an animation that isn't even visible. Fixing the diagnosis
without fixing this leaves the headline complaint intact.

### Missed Bug #2 — Grant doesn't stop an in-flight fling animation → double-commit race.
`onPanResponderGrant` sets `animRef.current = null` but never calls `.stop()` on the running
animation, and never resets `animatingRef`. If the user touches the dial mid-fling, the old
animation keeps running and its completion callback fires `commit(finalY)` **during the new
gesture**, overwriting the fresh drag position and firing a spurious `onChange`. Result: the dial
jumps to a stale target mid-drag. This is a second, independent "the dial jumped somewhere I
didn't put it" vector — and on a year dial with a stale closure it can compound with Bug #1's
teleport. (Related: `animatingRef` "blocks the useEffect from re-syncing" — there is no useEffect
in this component. Dead state, misleading comment.)

### Missed Bug #3 — Full React re-render per move event.
`onPanResponderMove` calls `setY(next)` on every touch move → re-render of the component (and, on
date screens, the parent via live `onChange` → `setDateDay/Month/Year` → screen re-render). On a
busy screen this is precisely what starves the JS thread and loses the responder race in Q1/2.
The drag path should be driven by a native/animated value, not React state. This is the mechanical
link between "feels laggy" and "scroll steals my gesture."

### Missed observation #4 — Live `onChange` during drag mutates parent state with transient,
clamped values. On date screens the parent's `dateYear` is 2099 (or 2030 after the change)
*mid-gesture*. Any save/validate/preview logic reading that state during a drag sees garbage.
Emit `onChange` on release/commit only (or emit a separate "preview" channel), and let the
parent stay clean.

### Missed observation #5 — Accessibility & input parity: zero.
No `accessibilityRole="adjustable"`/`accessibilityValue`, no keyboard/switch-control support, no
reduced-motion handling. The dials are invisible to VoiceOver as value pickers. Not the cause of
the reported bugs, but it's a real gap for a control that's supposed to "stay."

---

## Q3. Is PanResponder the wrong tool in RN 0.88?

**Blunt answer: PanResponder is not "wrong" so much as architecturally outdated for this use
case, and in RN 0.88 (New Architecture default) it's the weak link, not a fixable detail.**

- PanResponder's responder negotiation is **JS-thread mediated**: every `onStartShouldSet…`
  callback crosses into JS. On iOS, the competing `UIScrollView` pan runs natively. Under JS load
  this loses races — exactly the reported symptom. No amount of threshold tuning inside
  PanResponder fixes a thread-priority problem.
- `onPanResponderTerminationRequest: () => false` is an Android-leaning guarantee; iOS system
  gestures can still terminate. You cannot make PanResponder "never lose" on iOS.
- The component also needs per-frame visual updates during drag and fling. With PanResponder that
  means `setState` per frame (Bug #3) or `Animated` with `useNativeDriver: false` (point 5) — both
  bad. With **reanimated + gesture-handler**, the Pan gesture, the transform, and the snap/fling
  spring all run on the UI thread in worklets; React never re-renders during a gesture; the parent
  ScrollView competes via `Gesture.SimultaneousWithExternalGesture` / `activeOffsetY` natively.
- **Is it the right re-code target? Yes** — `react-native-gesture-handler` v3 +
  `react-native-reanimated` v4 (+ `react-native-worklets`) are the supported, Expo-SDK-58-aligned
  stack, they handle iOS/Android gesture competition properly, and `expo-haptics` (or
  `HapticFeedback` in a worklet via a module) gives per-row detents. **Neither is currently in
  `package.json`** — that's an install + config step (gesture-handler needs its root container in
  `App.tsx`/entry; reanimated v4 needs the worklets plugin/babel config), so budget for it.
- Can PanResponder be "made to work"? Partially: you can fix Bug #1 (attach the animated value),
  Bug #2 (stop on grant), bound the drag, add haptics on commit, and reduce re-renders by driving
  the strip with a single `Animated.View` + `setNativeProps`/listener instead of state. You will
  get *acceptable*. You will not get *iOS-native-feeling* — the JS-thread race and termination
  behavior are inherent. If "smooth" is the bar (it is, per the prompt), PanResponder is out.

## Q4. Year dial (2000–2030, 31 values) — best interaction model

For a 31-value year band, the slot-machine wrap model is the wrong metaphor. Recommended:

1. **No wraparound on year.** Hard bounds with rubber-band overscroll (resistance past the ends),
   so 2030 drags back to 2030, not to 2000. Wrap is fine for minutes/seconds (0–59 ring) and
   rounds; it is wrong for a calendar year.
2. **Bound drag to the band** (clamp `y` to `[-max*rowH, -min*rowH]` with rubber-band beyond),
   which structurally kills the 2099-class jumps regardless of fling caps.
3. **Fling capped relative to the band** — e.g. ≤ ~6–8 rows *or* ≤ 25% of range, whichever is
   smaller — with velocity-scaled decay. On a 31-value band that's ~4–7 years per hard flick:
   enough to go 2000→2026 in 3–4 flicks, not enough to overshoot by accident.
4. **Haptic detent per row crossing** (`expo-haptics` `impactAsync({ impactStyle: 'light' })`,
   throttled to row boundaries, fired from the worklet/animation callback — not from React).
   This is the single biggest "feels deliberate" win and it's cheap.
5. Consider **decade affordance** for year: since the range is now 31 years, a small "+/−" stepper
   or long-press acceleration on the year dial is more honest than pretending a 72px well is a
   precision instrument. (Optional; Allen's call.)
6. Keep `clampDate` as the save-time safety net, but update its year bound in the same PR as the
   dial range (see Point 1's three-hardcoded-places warning).

## Q5. Full re-code justified?

**A full *app* re-code: no. A contained rewrite of `DialValue` internals: yes — and it's smaller
than it sounds.**

- The quick wins (A) alone do NOT get to "smooth," because they don't touch the two things that
  actually break the feel: Bug #1 (fling doesn't animate — though this *is* fixable in place, it's
  a 20-line fix) and the JS-thread gesture race (not fixable in place with PanResponder).
- The realistic path:
  1. **Today (if a hotfix is needed):** fix Bug #1 (attach the animated value or animate state via
     listener), fix Bug #2 (`.stop()` + reset flags on grant), bound drag to the band, remove live
     mid-drag `onChange`. That's an afternoon and makes the current dials *correct*.
  2. **Proper fix (one component, ~200–300 lines):** rewrite `DialValue` on gesture-handler +
     reanimated — keep `dialMath.ts` (it's sound and unit-tested; re-express `flingTarget` as a
     reanimated spring/decay config), keep the visual layer (rows, band, colors — it's fine),
     keep the `DialValueRef.getValue()` API so **no call site changes** except optionally wiring
     live `onChange` properly. `DateDials`, `dialDate`, and the three screens are untouched.
  3. Add `expo-haptics` detents in the same pass.
- This is a "replace the gesture/physics layer, keep the face and the brain" rewrite — the hybrid
  option C in the prompt. It is justified. What is NOT justified: replacing the dials with a
  calendar/picker widget (Allen's call stands), or rewriting screens/call sites.

## Q6. iOS-specific pitfalls not accounted for

1. **JS-thread dispatch latency** is the real scroll-conflict mechanism (covered above); tuning
   `onMoveShouldSet…` thresholds is tuning dead code (Point 2).
2. **`terminationRequest: false` doesn't hold on iOS** against system gestures (home-indicator
   swipe, notification banner, Control Center). Expect terminations; design for them (revert is
   fine) instead of pretending they can't happen.
3. **ProMotion (120Hz) iPads/iPhones:** `setState`-per-frame drag is especially bad there;
   UI-thread animation is not optional on those devices if "smooth" is the bar.
4. **Haptics on Expo Go vs TestFlight:** `expo-haptics` works in Expo Go on iOS (it's a bundled
   module) and in dev/testflight builds — but haptic *feedback generators* fired at high frequency
   from the JS thread will stutter; fire detents from the UI thread (worklet) or throttle to row
   crossings. On Android, expo-haptics support is device-dependent — don't promise detents there
   without a fallback.
5. **`Animated` + `useNativeDriver: false` + transform on a re-rendering parent** — already
   covered, but note the native driver in RN 0.88 supports transform/opacity only; the current
   code's `useNativeDriver: false` was presumably chosen because "the animated value feeds React
   state" — with reanimated that constraint disappears entirely.
6. **gesture-handler setup gotchas:** requires the gesture-handler root in the app entry
   (`GestureHandlerRootView`) and, on Expo SDK 58, the reanimated/worklets babel plugin ordering
   matters. Budget integration time; it's the most common place this rewrite goes sideways.
7. **Keyboard interplay on EnterWorkoutScreen:** the dials sit below three `TextInput`s in a
   ScrollView with `keyboardShouldPersistTaps="handled"`; when the keyboard is up, the visible
   scroll area shrinks and dial touches near the keyboard edge are ambiguous. Test the date-dial
   flow specifically with the keyboard open.
8. **Stale-closure responder** (Point 4) will bite the moment the year range becomes dynamic —
   fix it in the rewrite, don't patch it.

---

## Bottom line

- Diagnosis scorecard: **4 right, 2 wrong-ish (2099 mechanism, terminate fix), 1 incomplete
  (fling), and it missed the bug that actually breaks the fling** (animated value bound to
  nothing) plus a grant/mid-fling race and a re-render-per-move storm.
- The 2099 jump = unbounded drag + wrap + live clamped `onChange`, **not** fling. Fix with
  bounded, non-wrapping year dial + release-only `onChange`.
- PanResponder can be patched to "acceptable," never to "smooth" on iOS in RN 0.88. The right
  target is gesture-handler v3 + reanimated v4, confined to `DialValue` internals — no call-site
  or screen changes, `dialMath` survives (re-expressed), visuals survive.
- Do the 20-line correctness hotfix now (Bug #1/#2 + drag bounds) if shipping pressure exists;
  schedule the contained rewrite as the real fix. Quick wins alone will not satisfy "smooth."
