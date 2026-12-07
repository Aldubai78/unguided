// ChamberEntryOverlay — the "descent" sequence (Phase 3.8).
//
// Fullscreen ROOT-LEVEL overlay (a plain absolute <Animated.View>, NOT a native
// <Modal>) that plays a themed message sequence while the user transitions from
// the password modal to the Chamber lobby. Same imperative-handle pattern as
// FreakConfirm and EggToast, but rendered at the app root (App.tsx, after the
// navigator) so it paints ABOVE every screen including the Chamber route.
// AppHeader (on Home) reaches it on demand via src/chamberOverlayHost.
//
// WHY not a <Modal>: a native modal holds up iOS's screen swap until it closes
// (proven by the 6s diagnostic on 2026-12-07: Home flashed even after 6s). A
// plain View can't hold the swap, so the Chamber route paints underneath it and
// the overlay fades over the already-painted Chamber — no Home flash.
//
//   open(reauthPromise) -> overlay fades in (300ms, JS Animated)
//   useEffect(visible) -> plays 4 messages (~600ms each, pure animation)
//            -> awaits reauthPromise (usually already resolved)
//            -> success: "Welcome" flash -> wait for ChamberLanding's
//                       chamberReady signal (or 3s safety) -> fade out -> resolve
//            -> fail:    "Access Denied" flash -> fade out -> resolve
//
// The message loop starts from a visible useEffect (replacing the old <Modal
// onShow>), guarded by sequenceStarted so a re-render can't restart it.
// BackHandler blocks back-press while visible (the <Modal> did this natively).
// Wrapped in React.memo so parent re-renders don't cascade into the overlay.
//
// Animation: whole overlay fades in (300ms) / out (200ms); per-message content
// fades in from bottom (300ms) → hold (300ms) → fade out (200ms). React Native
// Animated (no external libraries).

import React, { forwardRef, useImperativeHandle, useRef, useCallback, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Easing,
  BackHandler,
  Platform,
} from "react-native";
import { colors } from "../src/theme";
import { onChamberReady } from "../src/chamberReady";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ChamberEntryHandle {
  /** Plays the descent sequence. `reauthPromise` is a pre-started promise
   *  (the caller kicks off the network call before opening the overlay so it
   *  runs in parallel with the animation). Resolves when the overlay is done. */
  open: (reauthPromise: Promise<boolean>) => Promise<{ ok: boolean }>;
}

interface Props {
  handle: (h: ChamberEntryHandle) => void;
}

// ---------------------------------------------------------------------------
// Message sequence
// ---------------------------------------------------------------------------

interface Msg {
  emoji: string;
  text: string;
  sub?: string;
}

const DESCENT_MSGS: Msg[] = [
  { emoji: "🚀", text: "Heading down to the chamber..." },
  { emoji: "🚀", text: "Knocking the secret knock...", sub: "*knock knock knock*" },
  { emoji: "🚀", text: "Showing the secret hand signal...", sub: "🤙" },
  { emoji: "🚀", text: "Singing the secret passphrase...", sub: "🎵" },
];

const SUCCESS_MSG: Msg = { emoji: "🚀", text: "Welcome to the Chamber of Chaos" };
const FAIL_MSG: Msg = {
  emoji: "🚫",
  text: "Authentication failed. Access Denied.",
  sub: "Returning you to reality...",
};

const MSG_HOLD_MS = 600;
const FADE_IN_MS = 300;
const FADE_OUT_MS = 200;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const ChamberEntryOverlayInner = forwardRef<ChamberEntryHandle, Props>(
  ({ handle }, _ref) => {
    const [visible, setVisible] = React.useState(false);
    const [msgIndex, setMsgIndex] = React.useState(0);
    const [phase, setPhase] = React.useState<"descent" | "result">("descent");
    const [result, setResult] = React.useState<"success" | "fail">("success");

    // Animated values.
    // overlayOpacity: the WHOLE overlay's opacity (was the <Modal>'s native
    // fade). Now we animate a plain absolute <View>, so we fade it ourselves.
    const overlayOpacity = useRef(new Animated.Value(0)).current;
    // opacity + translateY: the per-MESSAGE content animation (unchanged).
    const opacity = useRef(new Animated.Value(0)).current;
    const translateY = useRef(new Animated.Value(20)).current;

    // Fade the whole overlay in (300ms). Starts the sequence AFTER the fade
    // completes — the plain-<View> replacement for the old <Modal onShow>.
    const fadeOverlayIn = useCallback(() => {
      overlayOpacity.setValue(0);
      Animated.timing(overlayOpacity, {
        toValue: 1,
        duration: FADE_IN_MS,
        useNativeDriver: true,
      }).start();
    }, [overlayOpacity]);

    // Fade the whole overlay out (200ms), then drop it from the tree.
    // Returns the Animated promise so the success path can chain on it.
    const fadeOverlayOut = useCallback((): Promise<void> => {
      return new Promise((resolve) => {
        Animated.timing(overlayOpacity, {
          toValue: 0,
          duration: FADE_OUT_MS,
          useNativeDriver: true,
        }).start(() => {
          setVisible(false);
          resolve();
        });
      });
    }, [overlayOpacity]);

    // Sequence state (refs — survive re-renders without triggering them)
    const cancelled = useRef(false);
    const sequenceStarted = useRef(false);
    const hiddenRef = useRef(false); // run-once guard for doHide (ready + safety timer)
    const pendingPromise = useRef<Promise<boolean> | null>(null);
    const resolverRef = useRef<((v: { ok: boolean }) => void) | null>(null);
    // Bug A fix (2026-12-07): the overlay no longer hides on a fixed 250ms timer.
    // On success it stays fully opaque until ChamberLanding signals it's painted
    // (via the one-shot chamberReady relay). These two refs hold the subscription
    // unsubscribe + the 3s safety timer, so a missed signal (fetch error) can't
    // strand the overlay. The fail path still hides immediately.
    const readyUnsubRef = useRef<(() => void) | null>(null);
    const readySafetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const clearReadyWait = () => {
      if (readyUnsubRef.current) {
        readyUnsubRef.current();
        readyUnsubRef.current = null;
      }
      if (readySafetyRef.current) {
        clearTimeout(readySafetyRef.current);
        readySafetyRef.current = null;
      }
    };

    // Play a single message: fade in → hold → fade out
    const playMessage = useCallback(
      (msg: Msg): Promise<void> => {
        return new Promise((resolve) => {
          opacity.setValue(0);
          translateY.setValue(20);

          Animated.parallel([
            Animated.timing(opacity, {
              toValue: 1,
              duration: FADE_IN_MS,
              easing: Easing.out(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(translateY, {
              toValue: 0,
              duration: FADE_IN_MS,
              easing: Easing.out(Easing.ease),
              useNativeDriver: true,
            }),
          ]).start(() => {
            if (cancelled.current) { resolve(); return; }
            setTimeout(() => {
              if (cancelled.current) { resolve(); return; }
              Animated.timing(opacity, {
                toValue: 0,
                duration: FADE_OUT_MS,
                easing: Easing.in(Easing.ease),
                useNativeDriver: true,
              }).start(() => {
                if (cancelled.current) { resolve(); return; }
                resolve();
              });
            }, MSG_HOLD_MS - FADE_OUT_MS);
          });
        });
      },
      [opacity, translateY]
    );

    // The message loop — starts in onShow (after Modal native fade completes).
    const startSequence = useCallback(async () => {
      if (sequenceStarted.current) return;
      sequenceStarted.current = true;

      setPhase("descent");

      // Play all 4 descent messages (pure animation)
      for (let i = 0; i < DESCENT_MSGS.length; i++) {
        if (cancelled.current) {
          setVisible(false);
          resolverRef.current?.({ ok: false });
          return;
        }
        setMsgIndex(i);
        await playMessage(DESCENT_MSGS[i]);
      }

      if (cancelled.current) {
        setVisible(false);
        resolverRef.current?.({ ok: false });
        return;
      }

      // Await the pre-started reauth promise.
      // By now (~2.4s of animation), it's likely already resolved.
      let ok = false;
      try {
        ok = await (pendingPromise.current ?? Promise.resolve(false));
      } catch {
        ok = false;
      }

      if (cancelled.current) {
        setVisible(false);
        resolverRef.current?.({ ok: false });
        return;
      }

      // Show result
      setPhase("result");
      setResult(ok ? "success" : "fail");
      await playMessage(ok ? SUCCESS_MSG : FAIL_MSG);

      if (cancelled.current) {
        resolverRef.current?.({ ok: false });
        return;
      }
      // Bug A fix (2026-12-07) — stage 2: the overlay stays fully opaque until
      // ChamberLanding signals it's painted, instead of hiding on a fixed timer.
      // The old 250ms timer hid the overlay before the Chamber route had painted
      // (ChamberLanding mounts in a loading state and paints after a useEffect
      // fetch), so the Home menu underneath was visible for a frame.
      const resolve = resolverRef.current;
      resolverRef.current = null;
      sequenceStarted.current = false;
      pendingPromise.current = null;
      if (ok) {
        // Subscribe BEFORE the resolve: AppHeader's .then(navigate) fires from
        // this resolve, mounting ChamberLanding under the overlay. When
        // ChamberLanding finishes its first non-loading render it calls
        // signalChamberReady() -> our listener -> hide the overlay (revealing the
        // painted Chamber, no Home flash). 3s safety: if the signal is missed
        // (fetch error, signal lost), the overlay still lifts so it can't strand
        // the user staring at "Welcome" forever.
        clearReadyWait();
        const doHide = () => {
          // Run-once: the ready signal and the 3s safety timer both call this.
          // Whichever lands first wins; the second is a no-op.
          if (hiddenRef.current || cancelled.current) return;
          hiddenRef.current = true;
          clearReadyWait();
          // Fade the overlay out over the already-painted Chamber, then drop it.
          void fadeOverlayOut();
        };
        readyUnsubRef.current = onChamberReady(doHide);
        readySafetyRef.current = setTimeout(doHide, 3000);
        // Resolve (triggers AppHeader to navigate to Chamber) while still opaque.
        resolve?.({ ok });
      } else {
        // Fail path returns to Home; hide immediately (no Chamber to reveal).
        clearReadyWait();
        resolve?.({ ok });
        // Fade out over the (still-visible) Home screen rather than a hard cut.
        if (!cancelled.current && !hiddenRef.current) {
          hiddenRef.current = true;
          void fadeOverlayOut();
        }
      }
    }, [playMessage, fadeOverlayOut]);

    // open() — stores the promise, shows the Modal, returns the awaitable.
    // The actual sequence starts in onShow.
    const open = useCallback(
      (reauthPromise: Promise<boolean>): Promise<{ ok: boolean }> => {
        if (cancelled.current) return Promise.resolve({ ok: false });
        cancelled.current = false;
        sequenceStarted.current = false;
        pendingPromise.current = reauthPromise;

        setMsgIndex(0);
        setPhase("descent");
        setResult("success");

        // Kill any in-flight animation from a prior open (a fast close->reopen
        // could leave the fade mid-flight) and reset all animated values so the
        // first message starts clean.
        overlayOpacity.stopAnimation();
        overlayOpacity.setValue(0);
        opacity.stopAnimation();
        opacity.setValue(0);
        translateY.stopAnimation();
        translateY.setValue(20);

        // Reset the run-once guard so doHide can fire again on this open.
        hiddenRef.current = false;

        setVisible(true);

        // Return a promise that resolves when the sequence finishes.
        // The sequence starts in onShow (after Modal fade-in completes).
        return new Promise<{ ok: boolean }>((resolve) => {
          resolverRef.current = resolve;
        });
      },
      [opacity, translateY]
    );

    useImperativeHandle(_ref, () => ({ open }), [open]);

    // Expose handle via prop (same pattern as FreakConfirm/EggToast).
    // open is stable (useCallback with stable refs), so this effect runs once.
    React.useEffect(() => {
      handle({ open });
      return () => {
        cancelled.current = true;
        clearReadyWait(); // drop any in-flight Chamber-ready subscription + timer
        // Full cleanup: stop any in-flight Animated values so a re-open on the
        // next mount doesn't inherit a half-faded state, and drop the View from
        // the tree. (We can't call setVisible(false) here — the component is
        // already unmounting — but the stopAnimation + the render guard handle it.)
        overlayOpacity.stopAnimation();
        overlayOpacity.setValue(0);
        opacity.stopAnimation();
        opacity.setValue(0);
        translateY.stopAnimation();
        translateY.setValue(20);
        handle({ open: async () => ({ ok: false }) });
      };
    }, [handle, open, overlayOpacity, opacity, translateY]);

    // Block the Android/iOS back button while the overlay is visible — the old
    // <Modal> did this natively (back = close the modal = cancel the descent).
    // A plain <View> doesn't, so without this a back-press during the descent
    // would pop the Home screen off the stack (or navigate back) mid-sequence,
    // stranding the overlay over a wrong screen. We return true to swallow it.
    useEffect(() => {
      if (!visible) return;
      const onBackPress = () => true; // block back while visible
      const sub = BackHandler.addEventListener("hardwareBackPress", onBackPress);
      return () => sub.remove();
    }, [visible]);

    // Start the descent sequence once the overlay is actually on screen.
    // Replaces the old <Modal onShow>: now that the overlay is a plain absolute
    // <View>, there's no native onShow — we drive it from a visible effect.
    // Guarded by sequenceStarted (set inside startSequence) so a re-render while
    // visible can't restart the fade/sequence. The 300ms overlay fade-in runs in
    // parallel; startSequence is a pure JS animation loop that doesn't race the
    // fade for frames the way the old Modal's appearance animation did.
    useEffect(() => {
      if (visible && !sequenceStarted.current) {
        fadeOverlayIn();
        startSequence();
      }
    }, [visible, fadeOverlayIn, startSequence]);

    const currentMsg: Msg =
      phase === "descent"
        ? DESCENT_MSGS[Math.min(msgIndex, DESCENT_MSGS.length - 1)]
        : result === "success"
          ? SUCCESS_MSG
          : FAIL_MSG;

    // Plain absolute <View> (NOT a native <Modal>): a native modal holds up
    // iOS's screen swap until it closes (proven by the 6s diagnostic), which is
    // exactly the Home flash we're killing. A View can't hold the swap, so the
    // Chamber route paints underneath it and the overlay simply fades over it.
    if (!visible) return null;
    return (
      <Animated.View
        pointerEvents="auto"
        style={[styles.root, { opacity: overlayOpacity }]}
      >
        <Animated.View
          style={[
            styles.msgWrap,
            { opacity, transform: [{ translateY }] },
          ]}
        >
          <Text style={styles.emoji}>{currentMsg.emoji}</Text>
          <Text style={styles.text}>{currentMsg.text}</Text>
          {currentMsg.sub && <Text style={styles.sub}>{currentMsg.sub}</Text>}
        </Animated.View>
      </Animated.View>
    );
  }
);

// React.memo: parent re-renders (setBusy, commitSignIn) don't cascade here.
const ChamberEntryOverlay = React.memo(ChamberEntryOverlayInner);

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  // Root-level overlay: absoluteFill so it covers the whole window (it's
  // rendered AFTER the NavigationContainer in App.tsx, so it paints above
  // every screen, including the Chamber screen underneath). Opaque bg is what
  // hides Home during the descent; the per-message fade is on the inner wrap.
  // absoluteFill inline (position:'absolute' + all edges 0) so it covers the
  // whole window. Opaque bg hides Home during the descent; the per-message fade
  // is on the inner msgWrap. Rendered at the app root (after the navigator), so
  // zIndex sits above every screen including the Chamber route underneath.
  root: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#0a0a0a",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    zIndex: 1000,
    // Android elevation: ensures the absolute View paints above the native
    // navigator's screen views (which are native surfaces with their own z). If
    // anything still shows through on Android, bump this further.
    elevation: Platform.OS === "android" ? 1000 : undefined,
  },
  msgWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  emoji: {
    fontSize: 48,
    marginBottom: 20,
  },
  text: {
    color: colors.accentSoft,
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 32,
  },
  sub: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: "500",
    marginTop: 12,
    textAlign: "center",
    fontStyle: "italic",
  },
});

export default ChamberEntryOverlay;
