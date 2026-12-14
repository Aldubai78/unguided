# DIAL MISSION PLAN — "Smooth Dials" (Unguided 1.0.10)

**Lead:** Doug · **Second opinions:** internal reviewer (DIAL-REVIEW-SECOND-OPINION.md) + Claude (external)
**Status:** GO (Allen, 2026-12-14) — five corrections folded in below · **Date:** 2026-12-14

---

## 0. Reconciled root-cause model (both reviews + my verification)

The dials have **three disagreeing notions of the range** that split the moment a finger crosses
an end:

| Layer | Behavior at range end |
|---|---|
| Render (`wrapIndex`) | **wraps** — reel loops forever, shows 2000 again past 2099 |
| Value (`clamp(round(-y/rowH))`) | **clamps/saturates** — pins at 2099 |
| Drag | **unbounded** — y goes anywhere |
| Fling (`flingTarget`) | clamps to `[0,max]`, **no `min`**, no wrap |

→ **The 2099 jump:** user rolls past the end, reel *reads* 2002 (wrapped), value *saves* 2099
(clamped). Happens at ANY range size. Cutting to 2000–2030 only moves the cliff; a 31-row wrap
still lets one swipe wrap 2030→2000.

→ **Scroll fight + random reset = ONE bug:** JS grants the touch on start; `onMove` applies `g.dy`
with no slop (the twitch); iOS native UIScrollView recognizer wins and *cancels the JS touch*;
terminate handler reverts (the "reset"). `terminationRequest: false` has no power over native scroll.
The `|dy|>4` engage threshold is **dead code** (start handler claims first).

→ **Why date dials feel worse than timer dials:** `onMove` fires `onChange` LIVE → on EnterWorkout/
PRs that's `setDateDay` → **whole screen re-renders per touch-move** (up to 120/s on iPad). Timer
dials pass `onChange={() => {}}` (no-op) — that's why they're the happy path. This thread-starvation
*causes* the scroll race.

→ **The fling doesn't animate at all** (internal reviewer): `onFling` creates an `Animated.Value`
attached to nothing; strip reads plain `y` state. Flick = 420ms freeze then teleport.

→ **Physics is only half-sound:** velocity jump at release (fixed 420ms cubic-out regardless of
release speed), friction far too heavy (0.72/frame vs iOS ~0.97), and a dead band (fling threshold
0.5 < STOP_V 0.55 → zero-distance "flings" that still play 420ms).

→ **min-awareness gap:** `wrapIndex(idx, max)` and `flingTarget(from, v, max)` take **no `min`**;
math was written for 0-based ranges. Every `min≠0` dial (day/month/year/rounds) depends on
component-side offset handling. Verified: `DateDials` passes min=1/min=2000; the math doesn't know.

---

## 1. Target architecture (the fix)

**Single domain model — each dial declares its mode:**

```ts
interface DialSpec {
  min: number; max: number;
  wrap: boolean;   // true = cyclic (min,sec,day,month) | false = linear (year,rounds)
}
```

- **wrap=true:** value computed with modulo, never clamped → unbounded drag is safe, reel and value
  can never disagree.
- **wrap=false:** rows past ends not rendered; over-drag gets **rubber-band resistance** (~1 row);
  NO wrap. This is how the native iOS date wheel works (day/month loop, year doesn't).
- **Value and render derived from ONE function** — no second source of truth.
- **`onChange` fires ONCE, on settle** — never during move. Kills the re-render storm.
- **Dial is controlled-at-rest, internal-while-touched:** ignore prop changes during gesture/settle,
  resync from prop when idle. (Fixes the uncontrolled-after-mount hazard properly.)
- **Year = bounded, NOT wrapping**, rubber-band, opens on current year.
  **Allen decision: `max = currentYear + 1`, dynamic — NO constant.** A `YEAR_MAX` constant with a
  "bump me" comment is still hardcoded and the wall returns in 2031. Dates past next year aren't
  useful for logging workouts/PRs anyway.
- **Live day clamping:** when month/year changes, clamp day live (iOS greys invalid days then rolls
  back). No more "dial 31/04, save, get 30/04 silently."

**Gesture + animation layer: rebuild on Gesture Handler + Reanimated.**
- PanResponder cannot reliably beat a native UIScrollView on iOS; it runs every frame on JS.
- New stack: `react-native-gesture-handler` + `react-native-reanimated` + `expo-haptics`.
- `Gesture.Pan().activeOffsetY([-6,6]).failOffsetX([-12,12])` + `blocksExternalGesture(scrollRef)`.
- **Constraint:** `blocksExternalGesture` only works if the parent is RNGH's `ScrollView`, not RN's.
  → EnterWorkout + PRs ScrollViews must migrate to RNGH ScrollView (or use `simultaneousExternal`
  + manual arbitration). This is the main integration cost.
- `GestureHandlerRootView` at app root (verified: NOT present today — must add).
- Fling settles with a **spring seeded with release velocity** (no velocity jump), retuned friction.
- Rows get `useAnimatedStyle` computing wrapped position on the **UI thread** — nothing renders
  through React during a gesture.
- **Haptics:** `Haptics.selectionAsync()` (picker tick), rate-limited to one tick per ~30–40ms.
  **Most iPads have no haptic hardware** — on iPad, positional confidence comes from VISUALS: strong
  center-row highlight, fade on off-rows, crisp snap. (Allen tests on iPad primarily.)
- **iPad trackpad/mouse:** enable `enableTrackpadTwoFingerGesture` (iPad is the primary device).
- **Accessibility:** `accessibilityRole="adjustable"` + increment/decrement actions (dials are
  currently inoperable with VoiceOver).

**Keep:** `dialMath.ts` (made min-aware + retuned constants), the visuals (date soft-blue / timer
red-LCD variants), the `DialValueRef` imperative API, and all call sites (zero call-site changes).

---

## 2. Phased execution

### Phase 0 — Prep & safety (no behavior change)
- [ ] Back up current `DialValue.tsx`, `dialMath.ts`, `dialDate.ts`, `DateDials.tsx` → `dougs_backups/`.
- [ ] Data check: DONE 2026-12-14 — zero records >2030 or =2099 in prs/workout_logs. Clean.
- [ ] Decide year max source: `currentYear + 1` vs config constant. (Recommend config constant
      `YEAR_MAX` in `app-config.ts`, set to 2030 per Allen, with a comment to bump it.)
- [ ] Allen's explicit "go" on installing 3 new deps (see §3).

### Phase 1 — Domain model + math (pure, unit-tested, no UI)
- [ ] Rewrite `dialMath.ts` to be **min-aware**: `wrapIndex(idx, min, max)`, `flingTarget(from, v,
      min, max, rowH, wrap)`, `snapTarget(...)` with velocity input.
- [ ] Add `rubberBand(offset, lo, hi)` for bounded dials.
- [ ] Retune physics: velocity-matched spring settle, lighter friction, remove the 0.5/0.55 dead band.
- [ ] Update `test/dialValue.test.ts`: cover min≠0 ranges, wrap vs non-wrap, rubber-band, spring
      target from velocity. Run `npx tsx --test`.
- [ ] **Allen correction #1 — PROPERTY TEST for the actual bug:** for every `y` across a wide sweep
      (including far past both ends), for every dial spec (wrap + bounded; min = 0, 1, 2000),
      **the row shown in the centre must equal the value that would be committed.** This one
      invariant test would have caught the 2099 bug and the 31/04 bug. Cheap; guards the rewrite.
- [ ] **Gate:** all tests green before touching the component.

### Phase 2 — Dependency integration (Allen's go required)
- [ ] Install via **`npx expo install react-native-gesture-handler react-native-reanimated expo-haptics`**
      — the built-in way to get SDK-58-matching versions (Allen's correction; no hand-checking).
- [ ] Confirm the Reanimated/worklets **Babel plugin is active** (babel-preset-expo normally enables
      it automatically — verify babel.config.js). If missing, worklets fail in a confusing way.
- [ ] Add `GestureHandlerRootView` at app root (and confirm no dials live in RN Modals — verified
      they don't today).
- [ ] Rebuild + smoke test: app launches, existing dials still work (PanResponder path untouched).

### Phase 3 — DialValue rewrite (the ~200-line contained rebuild)
- [ ] New `DialValue.tsx` on RNGH Pan + Reanimated shared values + `useAnimatedStyle` rows.
- [ ] wrap/non-wrap modes per spec; rubber-band on bounded; spring settle w/ release velocity.
- [ ] `onChange` on settle only; controlled-at-rest / internal-while-touched.
- [ ] Haptic ticks (selectionAsync, rate-limited) + visual detents for iPad.
- [ ] `enableTrackpadTwoFingerGesture`; accessibility adjustable role.
- [ ] Keep `dialMath`, visuals, ref API, call sites unchanged.
- [ ] **Gate:** tsc clean; existing dial tests still pass; manual check on iPad via Metro —
      **timer screen ONLY** (no scrolling parent). Allen correction #2: the scroll fight is only
      fixed once Phase 4 moves screens to RNGH ScrollView, so a date-dial iPad check in Phase 3
      would still show scroll fighting and could look like the rewrite failed. Date screens get a
      **merged Phase 3+4 gate**.

### Phase 4 — Call-site migration (scroll arbitration)
- [ ] Migrate EnterWorkout + PRs `ScrollView` → RNGH `ScrollView` (required for
      `blocksExternalGesture`). Verify no layout/behavior regressions.
- [ ] **Allen correction #4 — "zero call-site changes" is NOT true:** Phase 4 changes the date call
      sites (new ScrollView, live day clamping, `onChange` now fires once on settle instead of on
      every move). Do not sign off as call-site-free.
- [ ] **`getValue()` during a settle must return the TARGET value**, not wherever the animation
      happens to be mid-flight (Confirm can be hit while a dial is still settling).
- [ ] Live day-clamping wiring: month/year change → clamp day live.
- [ ] **Allen correction #5 — clamp timing (iPad multi-touch):** you can drag two dials at once, so
      the month can change while the day dial is still under a finger. Under the
      controlled-at-rest / internal-while-touched rule, the clamp applies **when the day dial
      settles**, NOT mid-gesture. Written down explicitly so it doesn't get "fixed" later.
- [ ] Timer dials: confirm they still read via ref at Confirm (or migrate to onChange-on-settle for
      consistency — optional, keep if it works).

### Phase 5 — Version + verify + ship
- [ ] Bump to **1.0.10** (single source: app.json + build.gradle + app-config.ts).
- [ ] Full test pass on iPad (Metro) AND Android: date dials (no 2099, no scroll fight, no reset),
      timer dials (smooth fling), year bounded 2000–2030 with rubber-band.
- [ ] Build release APK, stage to NAS, Allen installs + final verify.
- [ ] **Allen correction #3 — TestFlight iOS release build:** add it to Phase 5, and make the iPad
      check **on the release build** the actual ship gate (the risk table already says judge feel on
      a release build; Expo Go's dev bundle is not representative, and iPad is the main device).
- [ ] Update ACTIVE-PLAN.md + checklist doc.

---

## 3. Dependencies to install (Allen's explicit go required)

| Package | Why | SDK 58 note |
|---|---|---|
| `react-native-gesture-handler` | Gesture.Pan + blocksExternalGesture (scroll arbitration) | verify bundled version |
| `react-native-reanimated` | UI-thread animation, spring settle, useAnimatedStyle | verify bundled version |
| `expo-haptics` | selectionAsync picker-tick haptics | ships with Expo |

**No other packages.** All three are Expo-Go compatible (verified by both reviews).

---

## 4. Risks & mitigations

| Risk | Mitigation |
|---|---|
| New native deps break the build | Phase 2 is isolated + smoke-tested before Phase 3 |
| RNGH ScrollView migration regresses layout | Phase 4 is separate; test each screen |
| `blocksExternalGesture` needs RNGH ScrollView | Verified constraint; migration is in-scope (Phase 4) |
| iPad has no haptics | Visual detents are the primary feedback; haptics are a bonus on iPhone |
| Year max hardcoded → bug returns in 2031 | Use `currentYear + 1` (dynamic), per Allen's decision |
| Data corruption from new clamp | Verified clean 2026-12-14; re-check before ship |
| Expo Go feel ≠ release feel | Judge final feel on TestFlight/release build, not Expo Go |

---

## 5. Out of scope (deliberately)
- Replacing dials with a calendar widget (Allen's call: dials stay).
- App-wide re-code (contained to DialValue internals only).
- Quick-win patches (A1 fling-cap, A2 drag-clamp) — both reviews agree these patch the wrong layer.

---

## 6. Decisions — RESOLVED (Allen, 2026-12-14)
1. **Deps: YES** — install via `npx expo install` (SDK-58-matching versions, no hand-checking).
2. **Year max: `currentYear + 1`, dynamic.** No YEAR_MAX constant (see §1).
3. **Ship the dials ALONE as 1.0.10.** 1.0.9 ships as-is; the dial rewrite lands with nothing else
   in it, so if something regresses it is unambiguously attributable to this change.
4. **Testing: iPad first, AND Android is REQUIRED before ship.** Gesture Handler arbitrates
   dial-vs-scroll differently on Android — "no scroll fight on iPad" proves nothing about Android.
