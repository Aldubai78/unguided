// dialValue.property.test.ts — THE invariant test for the Dials v3 rewrite.
//
// Allen's correction #1 (2026-12-14): the 2099 bug and the 31/04 bug were both
// the same failure class — the row the user SEES disagreeing with the value
// that gets SAVED, once the finger crosses a range end.
//
// Allen's correction #2: a test that calls centerValue() on BOTH sides is
// TAUTOLOGICAL — it passes whatever the code does. So this test uses TWO
// DIFFERENT functions:
//   * displayValueAt(y)        — the DISPLAY side (what the centre row is
//                                labelled; the function DialValue v3 will use).
//   * savedValueAfterSettle(y,vY) — the SAVE side (the snapTarget settle path).
// and asserts they agree with EACH OTHER and with HAND-COMPUTED expectations.
//
// Run: cd app && npx tsx --test test/dialValue.property.test.ts

import { test } from "node:test";
import * as assert from "node:assert/strict";

import {
  centerValue,
  displayValueAt,
  savedValueAfterSettle,
  snapTarget,
  offsetForValue,
  clampOffsetRubber,
  specCount,
  type DialSpec,
} from "../components/dialMath.ts";

const ROW_H = 44;

// FIXED specs (Allen: tests must NOT read the clock — a max derived from the
// current date would silently change on Jan 1 and break hardcoded asserts).
const SPECS: DialSpec[] = [
  { min: 0, max: 59, wrap: true }, //      minutes / seconds
  { min: 1, max: 31, wrap: true }, //      day
  { min: 1, max: 12, wrap: true }, //      month
  { min: 2000, max: 2027, wrap: false }, // year (bounded) — FIXED 2027
  { min: 1, max: 99, wrap: false }, //     rounds (bounded)
];

// A wide sweep of offsets, including FAR past both ends (the bug territory).
function sweepOffsets(spec: DialSpec, rowH: number): number[] {
  const lo = -spec.max * rowH;
  const hi = -spec.min * rowH;
  const span = hi - lo;
  const ys: number[] = [];
  for (let y = lo - span; y <= hi + span; y += rowH / 4) ys.push(y);
  for (let k = 1; k <= 50; k++) {
    ys.push(lo - k * rowH * 7); // far past the top (max) end
    ys.push(hi + k * rowH * 7); // far past the bottom (min) end
  }
  return ys;
}

// ── The core invariant: DISPLAY === SAVE, for every y and every spec ───────
test("INVARIANT: displayed centre row === saved value (non-tautological)", () => {
  for (const spec of SPECS) {
    for (const y of sweepOffsets(spec, ROW_H)) {
      const shown = displayValueAt(y, spec, ROW_H); // what the user SEES
      const saved = savedValueAfterSettle(y, 0, spec, ROW_H); // what commits (vY=0: settle in place)

      assert.ok(
        shown >= spec.min && shown <= spec.max,
        `display ${shown} outside domain for ${JSON.stringify(spec)} at y=${y}`,
      );
      assert.equal(
        shown,
        saved,
        `DISPLAY/SAVE MISMATCH for ${JSON.stringify(spec)} at y=${y}: shows ${shown}, saves ${saved}`,
      );
    }
  }
});

// ── Hand-computed wrap expectations (Allen's point 1) ──────────────────────
// A wrapping dial past its ends must WRAP, not clamp. Day dial 1..31:
//   past 31 -> 1, then 2.  past 1 -> 31, then 30.
test("WRAP past ends: day dial 31->1->2 and 1->31->30 (display AND save)", () => {
  const day: DialSpec = { min: 1, max: 31, wrap: true };
  const count = specCount(day); // 31

  // Value 31 rests at y = -31*rowH. One row past (up) => value 1. Two => 2.
  const y31 = -31 * ROW_H;
  assert.equal(displayValueAt(y31 - 1 * ROW_H, day, ROW_H), 1, "one past 31 shows 1");
  assert.equal(displayValueAt(y31 - 2 * ROW_H, day, ROW_H), 2, "two past 31 shows 2");
  assert.equal(savedValueAfterSettle(y31 - 1 * ROW_H, 0, day, ROW_H), 1, "one past 31 saves 1");
  assert.equal(savedValueAfterSettle(y31 - 2 * ROW_H, 0, day, ROW_H), 2, "two past 31 saves 2");

  // Value 1 rests at y = -1*rowH. One row past (down) => value 31. Two => 30.
  const y1 = -1 * ROW_H;
  assert.equal(displayValueAt(y1 + 1 * ROW_H, day, ROW_H), 31, "one past 1 shows 31");
  assert.equal(displayValueAt(y1 + 2 * ROW_H, day, ROW_H), 30, "two past 1 shows 30");
  assert.equal(savedValueAfterSettle(y1 + 1 * ROW_H, 0, day, ROW_H), 31, "one past 1 saves 31");
  assert.equal(savedValueAfterSettle(y1 + 2 * ROW_H, 0, day, ROW_H), 30, "two past 1 saves 30");

  // And centerValue (the internal source of truth) agrees on these too.
  assert.equal(centerValue(y31 - 1 * ROW_H, day, ROW_H), 1);
  assert.equal(centerValue(y1 + 1 * ROW_H, day, ROW_H), 31);
});

// ── Bounded dial: past the end, display saturates AND nothing past the end ─
// Allen's point 2: on a bounded dial the display must SHOW the clamped value
// at the far offset (rubber-band pulls it back; no row is drawn past the end),
// and the saved value must equal it.
test("BOUNDED past end: year dial displays AND saves the clamped max/min", () => {
  const year: DialSpec = { min: 2000, max: 2027, wrap: false };
  const count = specCount(year); // 28

  // Far past the TOP (max) end: y much more negative than -2027*rowH.
  const yPastTop = -(year.max + 10 * count) * ROW_H;
  assert.equal(displayValueAt(yPastTop, year, ROW_H), 2027, "past-top displays max");
  assert.equal(savedValueAfterSettle(yPastTop, 0, year, ROW_H), 2027, "past-top saves max");

  // Far past the BOTTOM (min) end.
  const yPastBottom = -(year.min - 10 * count) * ROW_H;
  assert.equal(displayValueAt(yPastBottom, year, ROW_H), 2000, "past-bottom displays min");
  assert.equal(savedValueAfterSettle(yPastBottom, 0, year, ROW_H), 2000, "past-bottom saves min");

  // The rubber-band clamp keeps the RESTING offset within resistance of the
  // band (it compresses, never runs away) — so the displayed row is always a
  // real domain row, never a phantom past-the-end row.
  const lo = -year.max * ROW_H;
  const hi = -year.min * ROW_H;
  const rested = clampOffsetRubber(yPastTop, lo, hi, ROW_H);
  const restedShown = displayValueAt(rested, year, ROW_H);
  assert.equal(restedShown, 2027, "rubber-banded rest still displays max");

  // Allen (2026-12-14): cover the FINGER HELD PAST THE END — the exact moment
  // the old bug showed up. While the finger is still down and over-pulled
  // (offset beyond the band, BEFORE the rubber band pulls back), the centre
  // row must still show 2027 — not 2028, not a wrapped 2000, not an empty
  // row. Sample several over-pulled offsets past the top end.
  for (const over of [1, 2, 5, 13, 40]) {
    const yOverTop = -(year.max + over) * ROW_H; // finger pulled `over` rows past max
    assert.equal(
      displayValueAt(yOverTop, year, ROW_H),
      2027,
      `finger held ${over} rows past top must still display 2027 (got ${displayValueAt(yOverTop, year, ROW_H)})`,
    );
  }
  // And past the BOTTOM end while held: must show 2000, never 1999 or wrapped.
  for (const over of [1, 2, 5, 13, 40]) {
    const yOverBottom = -(year.min - over) * ROW_H;
    assert.equal(
      displayValueAt(yOverBottom, year, ROW_H),
      2000,
      `finger held ${over} rows past bottom must still display 2000 (got ${displayValueAt(yOverBottom, year, ROW_H)})`,
    );
  }
});

// ── snapTarget never lands outside the domain (wrap or bounded) ────────────
test("snapTarget stays in domain across velocities and offsets", () => {
  for (const spec of SPECS) {
    for (const y of sweepOffsets(spec, ROW_H)) {
      for (const vY of [-8, -2, -0.6, 0, 0.6, 2, 8]) {
        const targetY = snapTarget(y, vY, spec, ROW_H);
        const targetVal = displayValueAt(targetY, spec, ROW_H);
        assert.ok(
          targetVal >= spec.min && targetVal <= spec.max,
          `snapTarget escaped domain: ${JSON.stringify(spec)} y=${y} vY=${vY} -> ${targetVal}`,
        );
      }
    }
  }
});

// ── offsetForValue round-trips: resting at value v displays v ──────────────
test("offsetForValue(value) rests the centre row ON that value", () => {
  for (const spec of SPECS) {
    for (let v = spec.min; v <= spec.max; v++) {
      const y = offsetForValue(v, spec, ROW_H);
      assert.equal(
        displayValueAt(y, spec, ROW_H),
        v,
        `offsetForValue(${v}) for ${JSON.stringify(spec)} displays ${displayValueAt(y, spec, ROW_H)}`,
      );
    }
  }
});

// ── REGRESSION: the 31/04 day-dial class — never renders 0 or 32 ───────────
test("REGRESSION: day dial never renders 0 or 32 anywhere in the sweep", () => {
  const day: DialSpec = { min: 1, max: 31, wrap: true };
  for (const y of sweepOffsets(day, ROW_H)) {
    const v = displayValueAt(y, day, ROW_H);
    assert.ok(v >= 1 && v <= 31, `day dial rendered ${v} (must be 1..31) at y=${y}`);
  }
});
