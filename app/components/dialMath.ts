// dialMath.ts — PURE value/physics math for the rolling dial selector.
//
// Kept RN-free so it's unit-testable in Node (tsx can't load react-native).
//
// ── Dials v3 (2026-12-14): min-aware + wrap-aware domain model ─────────────
// The v2 math was written for 0-based ranges (0..max). Date dials need min≠0
// (day/month start at 1, year at 2000) and the year dial must be BOUNDED
// (no wrap) while day/month/minutes wrap. The v2 functions couldn't express
// that, which is how the reel-wrap vs value-clamp disagreement (the 2099 /
// 31-04 bugs) slipped through.
//
// v3 model — ONE domain model, each dial declares its mode:
//   * wrap=true  (cyclic: minutes, seconds, day, month): value is computed
//     with modulo and NEVER clamped, so an unbounded drag is safe and the
//     rendered row can never disagree with the committed value.
//   * wrap=false (linear: year, rounds): values past the ends are not part of
//     the domain; over-drag gets rubber-band resistance; the committed value
//     is clamped to [min, max].
//
// The invariant the whole rewrite is judged by (see test/dialValue.test.ts):
//   for ANY y and ANY spec, centerValue(y, spec) === committedValue(y, spec)
// i.e. the row shown in the centre is always exactly the value that commits.
//
// ── v2 legacy (DEPRECATED — delete after the Phase 3 rewrite) ─────────────
// snapY / decayDistance / flingTarget / wrapIndex below are the original
// 0-based helpers. They are kept ONLY so the existing v2 test suite stays
// green during the transition. Allen's rule (2026-12-14): the rewritten
// DialValue must NOT import these (importing flingTarget/wrapIndex would
// reintroduce the wrap-vs-clamp bug). Once DialValue v3 lands, delete these
// four functions AND test/dialValue.test.ts. decayDistance/snapY are still
// used internally by the v3 snapTarget, so they stay; flingTarget and
// wrapIndex are the two that must never be imported by new code.

export const ROW_H = 44; // px per digit row (Dials v2: 48->44 so the selected row is obvious)

// Dials v2 physics: snappier snap, less "coast forever".
const FRICTION = 0.72; // per-frame velocity retention (16ms frames)
const STOP_V = 0.55; // px/ms — below this, the coast stops and we snap
const MAX_STEPS = 8; // cap fling travel to a deliberate 3-8 rows (no 40-swipes, no coast-forever)

// Single source of truth for the tuning constants, readable from worklets.
// Reanimated 4's worklets plugin captures module-level constants referenced in a
// worklet BODY, but identifiers used ONLY as default parameter values are not
// captured — they throw ReferenceError on the UI thread. So worklet params are
// made optional and defaulted INSIDE the body via `?? DIAL_PHYSICS.X` (see the
// guard test test/dialWorkletDefaults.test.ts that forbids default params).
export const DIAL_PHYSICS = {
  FRICTION,
  STOP_V,
  MAX_STEPS,
  ROW_H,
} as const;

/** Snap a y offset to the nearest row boundary. */
export function snapY(y: number, rowH?: number): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  const s = Math.round(y / rh) * rh;
  return s === 0 ? 0 : s; // normalize -0 -> 0 (Object.is distinguishes them)
}

/** Total signed distance (px) a fling coasts before stopping.
 *  v0 in px/ms; v0>0 = coasting upward (value increasing). */
export function decayDistance(
  v0: number,
  friction?: number,
  stopV?: number,
  dt?: number,
): number {
  'worklet';
  // Defaults resolved in the BODY (not default params) — see DIAL_PHYSICS note.
  const f = friction ?? DIAL_PHYSICS.FRICTION;
  const s = stopV ?? DIAL_PHYSICS.STOP_V;
  const step = dt ?? 16;
  if (v0 === 0) return 0;
  const sign = v0 > 0 ? 1 : -1;
  let v = Math.abs(v0);
  let dist = 0;
  let guard = 0;
  while (v > s && guard++ < 1200) {
    dist += v * step; // px this frame (v is px/ms, step is ms)
    v *= f;
  }
  return sign * dist;
}

/** Final value (CLAMPED to [0, max]) after a fling from `from` with velocity
 *  `v` px/ms. No wraparound on fling — flick speed maps monotonically to
 *  distance (fast = far, slow = near).
 *  @deprecated v2 helper. Do NOT import in DialValue v3 — use snapTarget(),
 *  which is min-aware and wrap-aware. Slated for deletion after Phase 3. */
export function flingTarget(from: number, v: number, max: number, rowH: number = 44): number {
  if (max <= 0) return 0;
  const dist = decayDistance(v); // signed px
  const delta = Math.round(dist / rowH); // up (v>0) => +values
  const capped = from + Math.max(-MAX_STEPS, Math.min(MAX_STEPS, delta));
  return Math.max(0, Math.min(max, capped)); // clamp, no wrap
}

/** Wrap an arbitrary index to a value in [0, max] (slot-dial style).
 *  @deprecated v2 helper. 0-based and min-blind — do NOT import in DialValue
 *  v3 (use centerValue()). Slated for deletion after Phase 3. */
export function wrapIndex(idx: number, max: number): number {
  if (max <= 0) return 0;
  return ((idx % (max + 1)) + (max + 1)) % (max + 1);
}

// ═══════════════════════════════════════════════════════════════════════════
// v3 — min-aware, wrap-aware domain model
// ═══════════════════════════════════════════════════════════════════════════

/** A dial's value domain. wrap=true cycles [min..max]; wrap=false is bounded. */
export interface DialSpec {
  min: number;
  max: number;
  wrap: boolean;
}

/** Number of distinct values in the domain (>=1). */
export function specCount(spec: DialSpec): number {
  'worklet';
  return spec.max - spec.min + 1;
}

/** Canonical modulo into [0, count) — always non-negative (JS % can be negative). */
function mod(n: number, m: number): number {
  'worklet';
  return ((n % m) + m) % m;
}

/** The value at strip offset y for a spec.
 *  wrap=true  -> modulo, never clamped (the reel and value can't disagree).
 *  wrap=false -> clamped to [min, max].
 *  THIS is the single source of truth: the centre row and the committed value
 *  both come from here, so they can never diverge. */
export function centerValue(y: number, spec: DialSpec, rowH?: number): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  // y = -value*rowH  =>  value = -y/rowH. Work on the VALUE axis directly so
  // the clamp direction is unambiguous (past the TOP end => max, past the
  // BOTTOM end => min). The v2 bug clamped on the index axis and got the
  // direction backwards for min!=0 ranges.
  const valExact = -y / rh;
  if (spec.wrap) {
    const idx = Math.round(valExact); // row index under the centre line
    return spec.min + mod(idx - spec.min, specCount(spec));
  }
  return Math.max(spec.min, Math.min(spec.max, Math.round(valExact)));
}

/** Rubber-band resistance for bounded dials: past an end, travel is compressed
 *  (like iOS overscroll). `over` is how far past the boundary we are in px;
 *  `rowH` scales the compression (passed in, NOT module-global — worklets can't
 *  safely touch module-level mutable state). Returns the resisted offset delta
 *  to ADD to the boundary position. */
export function rubberBand(over: number, rowH: number, resistance?: number): number {
  'worklet';
  const res = resistance ?? 0.5;
  // Compress: 1px of over-drag moves the strip resistance px (diminishing).
  // sign preserved. The rowH*4 term sets the scale at which compression kicks in.
  const sign = over < 0 ? -1 : 1;
  const mag = Math.abs(over);
  return sign * (mag * res / (1 + mag / (rowH * 4)));
}

/** Clamp an offset into the [lo, hi] band (offsets), applying rubber-band
 *  resistance outside it. lo/hi are y offsets (negative, since y = -idx*rowH):
 *  lo = -max*rowH (top), hi = -min*rowH (bottom). */
export function clampOffsetRubber(
  y: number,
  lo: number,
  hi: number,
  rowH?: number,
  resistance?: number,
): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  const res = resistance ?? 0.5;
  if (y > hi) return hi + rubberBand(y - hi, rh, res);
  if (y < lo) return lo + rubberBand(y - lo, rh, res); // y-lo is negative
  return y;
}

/** Snap target for a release: the offset the settle animation should reach.
 *  vY in px/ms (+down, matching PanResponder convention; gesture-handler gives
 *  px/s — convert with vY_ps/1000). Returns the snapped OFFSET.
 *  wrap=true  -> snap to nearest row, value wraps (no clamp).
 *  wrap=false -> project the fling, clamp the value to [min, max], return that
 *                value's exact offset (no rubber-band in the target). */
export function snapTarget(
  y: number,
  vY: number,
  spec: DialSpec,
  rowH?: number,
  maxSteps?: number,
): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  const steps = maxSteps ?? DIAL_PHYSICS.MAX_STEPS;
  const count = specCount(spec);
  if (spec.wrap) {
    // Project the fling in VALUE space so it wraps cleanly.
    const fromVal = centerValue(y, spec, rh);
    const dist = decayDistance(-vY); // signed px of coast (vY>0 down => value decreases)
    const delta = Math.round(dist / rh);
    const cappedDelta = Math.max(-steps, Math.min(steps, delta));
    const targetVal = spec.min + mod(fromVal + cappedDelta - spec.min, count);
    return -targetVal * rh;
  }
  // Bounded: project, clamp value, return exact offset.
  const fromVal = centerValue(y, spec, rh);
  const dist = decayDistance(-vY);
  const delta = Math.round(dist / rh);
  const capped = Math.max(-steps, Math.min(steps, delta));
  const targetVal = Math.max(spec.min, Math.min(spec.max, fromVal + capped));
  return -targetVal * rh;
}

/** The offset a dial should REST at for a given value (wrap dials: any
 *  equivalent offset is fine; we return the canonical one in [lo, hi]). */
export function offsetForValue(val: number, spec: DialSpec, rowH?: number): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  if (spec.wrap) {
    // Canonical: bring val into [min, max] via modulo, then offset.
    const v = spec.min + mod(val - spec.min, specCount(spec));
    return -v * rh;
  }
  const v = Math.max(spec.min, Math.min(spec.max, val));
  return -v * rh;
}

// ── Display vs Save: the two sides of the invariant (Allen, 2026-12-14) ─────
// The bug class is "the row the user SEES != the value that gets SAVED". To
// test that NON-tautologically, the display side and the save side must use
// DIFFERENT functions, and the test asserts they agree (and match hand-
// computed expectations). centerValue() alone cannot do this — a test that
// calls it on both sides always passes.
//
//   displayValueAt(y, spec)  -> what the CENTRE ROW is labelled. This is the
//     function DialValue v3 uses to pick the centre row's text (Phase 3).
//   savedValueAfterSettle(y, vY, spec) -> what commits when the dial settles
//     from offset y with release velocity vY (the snapTarget -> value path).
//
// displayValueAt is deliberately written as an INDEPENDENT implementation of
// the row-labelling rule (it does NOT call centerValue), so if the two ever
// disagree the test fails — that is the whole point.

/** The value the centre row is LABELLED with at offset y (display side).
 *  Mirrors the render rule DialValue v3 will use: the row index under the
 *  centre line, wrapped (cyclic) or clamped (bounded) into the domain.
 *  Independent of centerValue() on purpose — see the block comment above. */
export function displayValueAt(y: number, spec: DialSpec, rowH?: number): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  const rowIdx = Math.round(-y / rh); // which row sits under the centre line
  const count = specCount(spec);
  if (spec.wrap) {
    // Cyclic: the reel loops, so any index maps into [min, max] by modulo.
    const slot = (((rowIdx - spec.min) % count) + count) % count;
    return spec.min + slot;
  }
  // Bounded: no rows exist past the ends, so the label saturates.
  return Math.max(spec.min, Math.min(spec.max, rowIdx));
}

/** The value that COMMITS when the dial settles from offset y with release
 *  velocity vY (px/ms, +down). This is the save path: snapTarget() projects
 *  the fling to a target offset, then the settled value is read back. Uses
 *  snapTarget() (the real settle function), NOT displayValueAt(). */
export function savedValueAfterSettle(
  y: number,
  vY: number,
  spec: DialSpec,
  rowH?: number,
  maxSteps?: number,
): number {
  'worklet';
  const rh = rowH ?? DIAL_PHYSICS.ROW_H;
  const steps = maxSteps ?? DIAL_PHYSICS.MAX_STEPS;
  const targetY = snapTarget(y, vY, spec, rh, steps);
  // After settling, the centre row is at targetY; its label is the saved value.
  return displayValueAt(targetY, spec, rh);
}
