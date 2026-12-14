// DialValue.tsx — v3: a vertical "rolling dial" numeric selector.
//
// REWRITTEN 2026-12-14 (Dials v3 mission). The v2 component used PanResponder +
// Animated and had three structural bugs (see DIAL-MISSION-PLAN.md):
//   1. The fling Animated.Value was attached to NOTHING — a flick froze 420ms
//      then teleported.
//   2. The reel wrapped while the value clamped — past an end the displayed row
//      and the committed value disagreed (the 2099 / 31-04 bugs).
//   3. Every move event re-rendered the whole parent tree (live onChange), which
//      starved the JS thread and caused the iOS scroll fight.
//
// v3 fixes all three:
//   * Gesture Handler (RNGH) Pan + Reanimated shared values — the strip moves on
//     the UI thread, nothing renders through React during a gesture.
//   * ONE domain model (DialSpec: min/max/wrap). Row labels come from
//     displayValueAt() (the tested display function) and the committed value
//     from the same domain — they can never disagree. Bounded dials (year) get
//     rubber-band and NO wrap; cyclic dials (min/sec/day/month) wrap by modulo.
//   * onChange fires ONCE, on settle — never during move.
//
// PRESERVED from v2 (zero call-site changes):
//   * Props: value, max, min, onChange, label, rowH, width, variant.
//   * Imperative ref: getValue() — and per Allen, it returns the TARGET value
//     (where the dial is settling TO), not wherever the animation happens to be.
//   * Visuals: date = soft-blue band, timer = red LCD hairline; same palettes.
//   * Exported helpers re-exported from dialMath (ROW_H, snapY, flingTarget) so
//     existing imports keep working. (flingTarget is @deprecated but still
//     re-exported for back-compat until the v2 test file is deleted.)

import React, { useCallback, useEffect, useRef } from "react";
import { View, Text, StyleSheet } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  useAnimatedReaction,
  Easing,
} from "react-native-reanimated";
// Reanimated 4 deprecates runOnJS in favour of scheduleOnRN (from worklets).
// scheduleOnRN takes the function AND its args directly: scheduleOnRN(fn, a, b).
import { scheduleOnRN } from "react-native-worklets";
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

// ── DIAGNOSTIC (temporary): catch worklet errors and report to Metro ────────
// The v3 crash was an uncaught JS error thrown inside a worklet on a
// display-link frame → C++ abort → silent exit, with nothing in Metro. These
// wrappers catch the error and hop it to the JS thread so Metro prints the
// exact message + which worklet threw. REMOVE once the culprit is fixed.
function reportWorkletError(tag: string, msg: string) {
  // eslint-disable-next-line no-console
  console.error(`[DialValue worklet error] ${tag}: ${msg}`);
}

// Haptics must be fired from the JS thread, NOT directly inside a worklet
// (native module call from the UI thread is a crash suspect). scheduleOnRN
// hops to JS; this runs there.
function fireHaptic() {
  if (Platform.OS === "ios" || Platform.OS === "android") {
    Haptics.selectionAsync();
  }
}

import {
  ROW_H as DEFAULT_ROW_H,
  type DialSpec,
  displayValueAt,
  snapTarget,
  clampOffsetRubber,
  offsetForValue,
  specCount,
} from "./dialMath";

// Re-export the v2 helper names existing callers/tests import. (Deprecated but
// kept for back-compat; see dialMath.ts.)
export { ROW_H, snapY, flingTarget } from "./dialMath";

import { CHROME_MAX_SCALE } from "../src/textFit";

interface DialValueProps {
  value: number; // min..max (controlled at rest)
  max: number; // e.g. 59
  min?: number; // floor (default 0). Date dials use 1 so "00" is never a row.
  onChange: (v: number) => void;
  label?: string;
  rowH?: number; // px per row (default 48). Smaller for compact date dials.
  width?: number; // well width in px (default 76).
  variant?: "date" | "timer"; // date = soft-blue digits + band; timer = red LCD (default)
  wrap?: boolean; // cyclic (true, default) vs bounded/rubber-band (false). Year passes false.
}

export interface DialValueRef {
  getValue: () => number;
}

// Spring config for the settle (velocity-matched). damping/stiffness tuned so a
// hard flick glides and a soft one doesn't overshoot.
const SETTLE_SPRING = { damping: 26, stiffness: 220, mass: 1 };
// Haptic tick rate limit (ms) — one tick per row crossing, but not more often
// than this during a fast fling (Allen: limit to ~30-40ms).
const HAPTIC_MIN_INTERVAL_MS = 34;

const DialValue = React.forwardRef<DialValueRef, DialValueProps>(
  (
    { value, max, min = 0, onChange, label, rowH = DEFAULT_ROW_H, width = 76, variant = "timer", wrap = true },
    ref,
  ) => {
    // ── Shared values (UI thread) ───────────────────────────────────────────
    // Reanimated 4 serializes objects passed into worklets, so we CANNOT read a
    // useRef's .current inside a gesture callback / useAnimatedStyle /
    // useAnimatedReaction (throws "tried to modify key current of an object
    // already passed to a worklet"). min/max/wrap/rowH therefore live in SHARED
    // VALUES — readable AND writable from both threads. There are NO refs for
    // the domain at all (Allen's check #3: no render-phase ref writes that a
    // worklet could capture). The useEffect below keeps them in sync when the
    // props change (year max at New Year; day max once Phase 4 live-clamping
    // lands) — Allen's check #1.
    const specSV = useSharedValue<DialSpec>({ min, max, wrap });
    const rowHSV = useSharedValue(rowH);
    useEffect(() => {
      specSV.value = { min, max, wrap };
      rowHSV.value = rowH;
    }, [min, max, wrap, rowH]);

    // y = strip top offset in px. value rests at y = -value*rowH.
    const y = useSharedValue(-value * rowH);
    const gestureActive = useSharedValue(false);
    // The value the dial is settling TO (target), so getValue() can return it
    // even mid-settle (Allen: return the TARGET, not the in-flight position).
    const targetValue = useSharedValue(value);
    // Last row index we fired a haptic for (rate limiting).
    const lastHapticRow = useSharedValue(Number.NaN);
    const lastHapticTime = useSharedValue(0);

    // ── Imperative handle ───────────────────────────────────────────────────
    // getValue() returns the TARGET value (where we're settling to), clamped to
    // the domain — NOT the in-flight animated position. This is what Confirm
    // reads, so hitting Confirm mid-settle still commits the intended value.
    React.useImperativeHandle(
      ref,
      () => ({
        getValue: () => {
          const t = targetValue.value;
          const s = specSV.value; // shared value readable on JS thread too
          return Math.max(s.min, Math.min(s.max, Math.round(t)));
        },
      }),
      [],
    );

    // ── Resync from prop when idle (controlled at rest) ─────────────────────
    // Allen's rule: controlled at rest, internal while touched. Ignore prop
    // changes during a gesture or settle; resync when idle.
    const lastPropValue = useRef(value);
    useEffect(() => {
      if (value === lastPropValue.current) return;
      lastPropValue.current = value;
      // Only resync if not actively gesturing. (A settle in flight is allowed to
      // be overridden by a genuine external prop change.)
      if (!gestureActive.value) {
        y.value = withTiming(offsetForValue(value, specSV.value, rowH), {
          duration: 180,
          easing: Easing.out(Easing.cubic),
        });
        targetValue.value = value;
      }
    }, [value]);

    // ── Settle: snap + commit (commits via scheduleOnRN to the JS thread) ───
    // Allen's point 3: the component's commit AND getValue() must both be
    // displayValueAt(snapTarget(...)) — the same expression the property test's
    // save side (savedValueAfterSettle) uses. settle() computes exactly that.
    // Allen's check #2: commit must be STABLE. The gesture worklet captures
    // whichever `commit` existed when the gesture was built; if commit is
    // recreated each render its onChange goes stale. Keep it a useCallback with
    // an EMPTY dep list and read the latest onChange from a ref (safe: commit
    // runs on the JS thread, not a worklet).
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const commit = useCallback((settledVal: number) => {
      lastPropValue.current = settledVal;
      onChangeRef.current(settledVal);
    }, []);

    // NOTE: the settle logic lives inline in onEnd (below) so it runs as a
    // worklet on the UI thread and never touches a ref. The canonical save path
    // there is displayValueAt(snapTarget(...)) — the same expression the property
    // test's save side uses (Allen's point 3).

    // ── Gesture (RNGH Pan, runs on UI thread) ───────────────────────────────
    // RNGH v3: onUpdate gives translationY (accumulated px from gesture start)
    // and velocityY (px/s). onEnd's event DOES carry velocityY (it's part of
    // PanGestureHandlerEventPayload), so we read it straight off the end event —
    // no hand-rolled tracking, and no stale-velocity risk (the end event carries
    // the lift velocity, not the last onUpdate's).
    const startY = useSharedValue(0);
    const pan = Gesture.Pan()
      // Claim vertical-dominant drags; ignore horizontal swipes (let parent
      // handle them). activeOffsetY gives a small slop so a tap doesn't jitter.
      .activeOffsetY([-8, 8])
      .failOffsetX([-16, 16])
      // iPad trackpad/mouse two-finger scroll (iPad is the primary device).
      .enableTrackpadTwoFingerGesture(true)
      .onBegin(() => {
        try {
          gestureActive.value = true;
          startY.value = y.value; // freeze the resting offset as the baseline
          // Cancel any in-flight settle so a new touch starts from rest, not from
          // a stale animation (v2 bug: onGrant never stopped an in-flight fling).
          y.value = withTiming(y.value, { duration: 0 });
        } catch (e) {
          scheduleOnRN(reportWorkletError, "pan.onBegin", String(e));
        }
      })
      .onUpdate((e) => {
        try {
          // Read the UI-thread shared values (NOT refs — refs throw in worklets).
          const s = specSV.value;
          const rh = rowHSV.value;
          // translationY is accumulated from gesture start; +down = +Y.
          let next = startY.value + e.translationY;
          if (!s.wrap) {
            // Bounded: rubber-band past the ends instead of running away.
            const lo = -s.max * rh;
            const hi = -s.min * rh;
            next = clampOffsetRubber(next, lo, hi, rh);
          }
          y.value = next;
          // NOTE: no onChange here — Allen's rule, fire once on settle only.
        } catch (e) {
          scheduleOnRN(reportWorkletError, "pan.onUpdate", String(e));
        }
      })
      .onEnd((e) => {
        try {
          gestureActive.value = false;
          // e.velocityY is px/s (+down), from the end event itself. Run the settle
          // ON the UI thread (worklet) so snapTarget/spring never touch a ref;
          // only the final onChange commit hops to JS via scheduleOnRN.
          const s = specSV.value;
          const rh = rowHSV.value;
          const vPerMs = e.velocityY / 1000;
          const targetY = snapTarget(y.value, vPerMs, s, rh);
          const settledVal = displayValueAt(targetY, s, rh);
          targetValue.value = settledVal;
          y.value = withSpring(targetY, SETTLE_SPRING, (finished) => {
            if (finished) {
              scheduleOnRN(commit, settledVal);
            }
          });
        } catch (e) {
          scheduleOnRN(reportWorkletError, "pan.onEnd", String(e));
        }
      });

    // ── Haptic detents (UI thread reaction, rate-limited) ───────────────────
    // Fire a picker-tick when the centre row changes. Most iPads have no haptic
    // hardware — this is a bonus on iPhone; visuals carry the feedback on iPad.
    useAnimatedReaction(
      () => {
        try {
          const rh = rowHSV.value;
          return Math.round(-y.value / rh);
        } catch (e) {
          scheduleOnRN(reportWorkletError, "haptic.prepare", String(e));
          return -999;
        }
      },
      (rowIdx, prevRow) => {
        try {
          if (rowIdx === prevRow || !Number.isFinite(rowIdx)) return;
          // Rate-limit: skip if we ticked within HAPTIC_MIN_INTERVAL_MS.
          const now = Date.now();
          const last = lastHapticTime.value;
          if (now - last < HAPTIC_MIN_INTERVAL_MS) {
            lastHapticRow.value = rowIdx;
            return;
          }
          lastHapticTime.value = now;
          lastHapticRow.value = rowIdx;
          if (Platform.OS === "ios" || Platform.OS === "android") {
            // DIAGNOSTIC: Haptics.selectionAsync() called DIRECTLY in a worklet
            // is a prime crash suspect (native module from UI thread). Route it
            // through the JS thread instead — this is also the likely FIX.
            scheduleOnRN(fireHaptic);
          }
        } catch (e) {
          scheduleOnRN(reportWorkletError, "haptic.react", String(e));
        }
      },
    );

    // ── Render: a window of rows, each labelled by displayValueAt ───────────
    // The centre row's label uses displayValueAt() — the SAME tested function
    // the property test asserts against (Allen's Phase-3 gate). We render a
    // window of rows around the current centre and let each row's animated style
    // compute its own offset on the UI thread.
    const isDate = variant === "date";
    const digitSize = rowH >= 40 ? 24 : rowH >= 30 ? 19 : 15;

    // We render ROWS_VISIBLE rows centred on the current centre index. Because
    // ── Render: a STATIC strip of every value, moved by one transform ───────
    // Claude's 2026-12-14 guidance: drop the windowed-label approach (labels in
    // React state updated by a reaction run a frame behind the UI-thread
    // position, so digits visibly jump each time a row boundary is crossed).
    // Instead we render EVERY row ONCE as static text and move the whole strip
    // with a single translateY. Nothing is rendered through React during a
    // gesture; label and position can't disagree because labels never change.
    //
    // Geometry: value v rests at strip-local y = v*rowH (row v sits v*rowH below
    // the strip top). The well shows 3 rows with the centre at rowH from the top.
    // To bring value v to the centre line, strip translateY = rowH - v*rowH.
    // Our shared y = -v*rowH, so strip translateY = rowH + y. For WRAP dials we
    // render three copies of the strip and keep the offset modulo the strip
    // height so the middle copy is always the one on screen.
    const isWrap = wrap;
    const count = Math.max(0, max - min + 1);
    const stripH = count * rowH; // height of ONE copy of the strip
    const copies = isWrap ? 3 : 1;

    return (
      <GestureDetector gesture={pan}>
        <View style={styles.wrap} accessibilityRole="adjustable">
          {label ? (
            <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.label}>
              {label}
            </Text>
          ) : null}
          <View style={[styles.well, { height: rowH * 3, width }]}>
            <StaticStrip
              y={y}
              min={min}
              count={count}
              rowH={rowH}
              copies={copies}
              stripH={stripH}
              isWrap={isWrap}
              isDate={isDate}
              digitSize={digitSize}
            />
            {isDate ? (
              <View style={[styles.centerBand, { top: rowH, height: rowH }]} pointerEvents="none" />
            ) : (
              // Timer: a red glow band over the centre row so the SELECTED digit
              // reads brighter/more vibrant than the rest (Allen 2026-12-14).
              <View style={[styles.centerGlow, { top: rowH, height: rowH }]} pointerEvents="none" />
            )}
          </View>
        </View>
      </GestureDetector>
    );
  },
);

DialValue.displayName = "DialValue";

// ── StaticStrip: every value rendered ONCE as static text, moved by one transform
// Claude's 2026-12-14 guidance: the windowed-label approach (labels in React
// state, updated by a reaction) runs a frame behind the UI-thread position, so
// digits visibly jump each time a row boundary is crossed. Instead we render the
// ENTIRE strip once and translate the whole thing. Nothing is rendered through
// React during a gesture; label and position can't disagree because labels never
// change. Ranges are small (<=99 values, <=3 copies for wrap) so this is cheap.
//
// Geometry: value v (v = min + i for row i) sits at strip-local y = i*rowH. The
// well shows 3 rows with the centre at rowH from the top. To bring value v to
// the centre line: strip translateY = rowH - v*rowH = rowH + y (since y=-v*rowH).
// For WRAP dials we render three copies stacked and keep the offset modulo the
// strip height, so the middle copy is always the one on screen.
interface StaticStripProps {
  y: ReturnType<typeof useSharedValue<number>>;
  min: number;
  count: number; // number of distinct values (max - min + 1)
  rowH: number;
  copies: number; // 1 for bounded, 3 for wrap
  stripH: number; // height of ONE copy (count * rowH)
  isWrap: boolean;
  isDate: boolean;
  digitSize: number;
}

function StaticStrip({ y, min, count, rowH, copies, stripH, isWrap, isDate, digitSize }: StaticStripProps) {
  // One animated container translated on the UI thread. Bounded: translateY =
  // rowH + y. Wrap: keep the offset modulo stripH so the middle copy stays on
  // screen (the three copies tile the value range seamlessly).
  const stripStyle = useAnimatedStyle(() => {
    try {
      // Strip row i (value = min + i) sits at strip-local i*rowH. To bring value
      // v to the centre line (rowH from the well top): ty = rowH - (v-min)*rowH.
      // Our shared y = -v*rowH, so ty = rowH + y + min*rowH. The min*rowH term is
      // ESSENTIAL for bounded dials with min != 0 (e.g. year min=2000) — without
      // it the strip is off by min*rowH px (the 2026-12-14 "year numbers missing"
      // bug). For wrap dials the modulo below already accounts for the tiling, but
      // we still add min*rowH so the value→row mapping is consistent.
      let ty = rowH + y.value + min * rowH;
      if (isWrap && stripH > 0) {
        // Normalise into [-stripH, stripH) then shift so the middle copy covers
        // the well. Adding stripH keeps it positive; modulo keeps it bounded.
        ty = rowH + min * rowH + ((((y.value + stripH) % stripH) + stripH) % stripH) - stripH;
      }
      return { transform: [{ translateY: ty }] };
    } catch (e) {
      scheduleOnRN(reportWorkletError, "StaticStrip.style", String(e));
      return { transform: [{ translateY: rowH }] };
    }
  });

  // Render `copies` stacked strips; each is `count` rows of static text. For
  // bounded, copies=1 (one strip min..max). For wrap, copies=3 so there is
  // always a full strip above/below the well to scroll through.
  const rows: React.ReactNode[] = [];
  for (let c = 0; c < copies; c++) {
    for (let i = 0; i < count; i++) {
      const value = min + i;
      rows.push(
        <View key={`${c}-${i}`} style={[styles.row, { height: rowH }]}>
          <Text
            allowFontScaling={false}
            style={[
              styles.digit,
              { fontSize: digitSize },
              isDate ? styles.digitDimDate : styles.digitStrip,
            ]}
          >
            {String(value).padStart(2, "0")}
          </Text>
        </View>,
      );
    }
  }

  return (
    <Animated.View style={[styles.strip, stripStyle]}>
      {rows}
    </Animated.View>
  );
}

export default DialValue;

const styles = StyleSheet.create({
  wrap: { alignItems: "center" },
  label: {
    color: "#8a8a8a",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 6,
    textTransform: "uppercase",
  },
  well: {
    height: DEFAULT_ROW_H * 3,
    width: 76,
    backgroundColor: "#0c0c0c",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#242424",
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
  },
  // The strip is a vertical column of static rows, translated as one unit. It is
  // NOT clipped by the well via overflow (the well clips); the strip itself is a
  // plain column so rows stack top-to-bottom.
  strip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  row: {
    height: DEFAULT_ROW_H,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  digit: { fontSize: 26, fontWeight: "800", fontFamily: "monospace", letterSpacing: 1 },
  digitLit: {
    color: "#ff3b3b",
    textShadowColor: "rgba(255,59,59,0.55)",
    textShadowRadius: 8,
    textShadowOffset: { width: 0, height: 0 },
  },
  // Vibrant red for the static-strip digits (Allen 2026-12-14: "more vibrant
  // red"). Brighter base + stronger glow than the old dim #5a2a2a.
  digitStrip: {
    color: "#ff4d4d",
    textShadowColor: "rgba(255,77,77,0.7)",
    textShadowRadius: 10,
    textShadowOffset: { width: 0, height: 0 },
  },
  digitDim: { color: "#5a2a2a" },
  digitFaded: { opacity: 0.35 },
  digitLitDate: {
    color: "#60A5FA",
    textShadowColor: "rgba(96,165,250,0.45)",
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 0 },
  },
  digitDimDate: { color: "#71717A" },
  centerBand: {
    position: "absolute",
    left: 0,
    right: 0,
    backgroundColor: "rgba(96,165,250,0.10)",
    borderTopWidth: 1,
    borderTopColor: "rgba(96,165,250,0.22)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(96,165,250,0.22)",
  },
  // Timer centre-row highlight: a red glow that tints the selected digit so it
  // reads more vibrant than the neighbours (Allen 2026-12-14). Sits ON TOP of
  // the strip (painted after it) with a soft red wash + top/bottom edge lines.
  centerGlow: {
    position: "absolute",
    left: 0,
    right: 0,
    backgroundColor: "rgba(255,59,59,0.16)",
    borderTopWidth: 1,
    borderTopColor: "rgba(255,59,59,0.5)",
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,59,59,0.5)",
  },
  centerLine: {
    position: "absolute",
    left: 8,
    right: 8,
    height: 1,
    backgroundColor: "rgba(96,165,250,0.30)",
  },
});
