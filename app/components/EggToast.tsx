// EggToast — the easter-egg unlock popup.
//
// A single-button, colorful modal (no cancel). Used for the 🥚 Pac-Man
// easter-egg progression beats. Much lighter than FreakConfirm (no
// arm-and-shake, no two-tap) — just "here's your unlock, tap to continue."
//
// Usage:
//   const [egg, setEgg] = useState<EggToastHandle | null>(null);
//   <EggToast handle={setEgg} />
//   egg?.open({ title: "🥚 EASTER EGG", body: "1/4 unlocked!", okText: "🥚 Nice" });
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, View, Text, TouchableOpacity, Animated, StyleSheet, Platform } from "react-native";
import { soundOneUp, soundStageClear, soundSmbPipe } from "../src/audio/sounds";

export interface EggToastHandle {
  open: (opts: {
    title?: string;
    body: string;
    emoji?: string;
    okText?: string;
    color?: string;
    /** Easter-egg stage completed (1–4). Plays the stage cue on open:
     *  1–3 → 1up, 4 → stage clear. Omit for a silent modal. */
    stage?: number;
    /** Custom cue to play on open instead of `stage`. Omit → silent (or use
     *  `stage`). Set to "smbpipe" for the 🦈 egg-reset popup. */
    sound?: "smbpipe";
    /** Called when the egg modal is dismissed (after the fade-out). Use this to
     *  complete an action deferred until the egg is done — e.g. navigating away
     *  only AFTER the egg shows, so iOS can present it (a goBack() before the
     *  egg's <Modal> presents would unmount the screen → silent egg). */
    onDone?: () => void;
  }) => void;
}

export default function EggToast({
  handle,
  inline = false,
}: {
  handle: (h: EggToastHandle | null) => void;
  /**
   * inline=true: render as an absolutely-positioned View overlay instead of a
   * <Modal>. Use this when the egg must be shown WHILE another <Modal> is
   * already open (e.g. the WWT10 leaderboard modal) — iOS refuses to present a
   * second native Modal over an open one (silent no-op, which is why egg 5
   * never appeared on iOS). The overlay must be rendered INSIDE the parent
   * modal's content tree so it's a child View, not a sibling Modal. Matches the
   * FreakConfirm inline pattern.
   */
  inline?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [title, setTitle] = useState("🥚 EASTER EGG");
  const [body, setBody] = useState("");
  const [emoji, setEmoji] = useState("🥚");
  const [okText, setOkText] = useState("🥚 Nice");
  const [color, setColor] = useState("#ffd700");

  const scale = useRef(new Animated.Value(0.8)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  // Latest onDone, kept in a ref so close() (stable) can call it without
  // depending on it — avoids a stale-closure re-render loop.
  const doneRef = useRef<(() => void) | null>(null);
  // Run-once guard + fallback timer. onDone MUST fire exactly once no matter
  // how the egg closes (button tap, outside-tap, Android back, iOS
  // <Modal onDismiss>) — callers may defer a follow-up action (e.g. opening the
  // SavedModal) to it, so a missed onDone = that action never happens. The 800ms
  // fallback covers the case where none of the close paths fire (iOS <Modal
  // onDismiss> can silently fail), mirroring SavedModal's own fallback.
  //
  // ⚠️ 2026-12-07 fix: the fallback is armed at CLOSE (in close()), never at
  // open(). It used to start when the egg opened, so onDone (→ setSaved(true))
  // fired ~800ms after the egg APPEARED — while the egg's <Modal> was still on
  // screen — and iOS silently refused to present the follow-up modal over it
  // (the "Workout entered" / "PR recorded" popup never showing on eggs 2 & 3).
  // Starting it at close means it only exists once the egg has begun to close,
  // so it can never fire early, and it's a true safety net for a missed
  // onDismiss rather than a "time elapsed = done" trigger.
  const doneFiredRef = useRef(true);
  const doneFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearDoneFallback = useCallback(() => {
    if (doneFallbackRef.current) {
      clearTimeout(doneFallbackRef.current);
      doneFallbackRef.current = null;
    }
  }, []);
  const fireDone = useCallback(() => {
    if (doneFiredRef.current) return; // run-once
    doneFiredRef.current = true;
    clearDoneFallback();
    const done = doneRef.current;
    doneRef.current = null;
    if (done) done();
  }, [clearDoneFallback]);

  const open = useCallback((opts: Parameters<EggToastHandle["open"]>[0]) => {
    setTitle(opts.title || "🥚 EASTER EGG");
    setBody(opts.body || "");
    setEmoji(opts.emoji || "🥚");
    setOkText(opts.okText || "🥚 Nice");
    setColor(opts.color || "#ffd700");
    doneRef.current = opts.onDone ?? null;
    doneFiredRef.current = false;
    clearDoneFallback(); // never inherit a stale fallback from a prior open
    setVisible(true);
    // ⚠️ No onDone fallback timer here (2026-12-07). It used to be armed at open
    // (800ms) and fired before the user could close the egg, so the follow-up
    // modal was presented over a still-open <Modal> — a silent no-op on iOS.
    // The fallback now starts at close (see close() below).
    // Cue plays with the modal pop: explicit `sound` takes priority, else the
    // `stage` cue, else silent. Stages 1–4 play the coin/1-up cue; only the
    // final stage (5, World Wide Table) plays the easter-egg-complete cue.
    if (opts.sound === "smbpipe") {
      soundSmbPipe();
    } else if (opts.stage != null) {
      if (opts.stage >= 5) soundStageClear();
      else soundOneUp();
    }
    // Pop-in: scale 0.8→1.05→1.0 with fade.
    scale.setValue(0.8);
    opacity.setValue(0);
    Animated.parallel([
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.05, duration: 180, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1.0, duration: 80, useNativeDriver: true }),
      ]),
      Animated.timing(opacity, { toValue: 1, duration: 150, useNativeDriver: true }),
    ]).start();
  }, [scale, opacity]);

  // Every close path (button tap, outside-tap, Android back / onRequestClose)
  // funnels through here. The 800ms onDone fallback is armed HERE (at close),
  // never at open, so it can't fire while the egg is still on screen. On iOS we
  // also arm it as a safety net in case <Modal onDismiss> silently fails to
  // fire (a known RN / New-Arch issue); onDismiss={fireDone} clears it when it
  // does fire. On Android there's no onDismiss, so we complete immediately.
  const close = useCallback(() => {
    Animated.parallel([
      Animated.timing(scale, { toValue: 0.85, duration: 120, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 120, useNativeDriver: true }),
    ]).start(() => {
      setVisible(false);
      // Egg is gone. Complete the deferred action (run-once) — after the fade
      // so the user saw the toast.
      fireDone();
    });
  }, [scale, opacity, fireDone]);

  // The real close trigger for the modal: hide it, then (iOS) arm the 800ms
  // fallback in case onDismiss never fires. fireDone is idempotent, so if
  // onDismiss does fire first (onDismiss={fireDone}), the fallback becomes a
  // no-op. Android: no onDismiss, so onDismiss never fires and the fallback
  // MUST fire the deferred action — we still arm it (harmless: if the modal
  // somehow reports dismissal we double-fire, but run-once guards that).
  const onModalDismiss = useCallback(() => {
    setVisible(false);
    if (doneRef.current) {
      clearDoneFallback();
      doneFallbackRef.current = setTimeout(fireDone, 800); // started at CLOSE
    }
  }, [fireDone, clearDoneFallback]);

  const ref = useMemo<EggToastHandle>(() => ({ open }), [open]);
  useEffect(() => {
    handle(ref);
    return () => {
      handle(null);
      // Don't fire a stale fallback after the egg unmounts.
      clearDoneFallback();
    };
  }, [handle, ref, clearDoneFallback]);

  // The card content (shared by the <Modal> and inline wrappers).
  const cardInner = (
    <Animated.View style={[styles.card, { transform: [{ scale }], opacity, borderColor: color }]}>
      <Text style={styles.emoji}>{emoji}</Text>
      <Text style={[styles.title, { color }]}>{" "}{title}</Text>
      <Text style={styles.body}>{body}</Text>
      <TouchableOpacity style={[styles.btn, { backgroundColor: color }]} onPress={close} testID="egg-toast-ok">
        <Text style={styles.btnText}>{okText}</Text>
      </TouchableOpacity>
    </Animated.View>
  );
  const card = <View style={styles.overlay}>{cardInner}</View>;

  if (inline) {
    // Inline overlay: no <Modal> wrapper. Rendered as a direct child of the
    // parent modal. MUST be absoluteFill (all four edges 0) — a flex:1 here
    // would shrink to a content-sized wrapper (the "four dots" bug). The card
    // uses width:100% + maxWidth, which is correct under an absoluteFill parent.
    // box-none: the egg is a toast — it must NOT block the leaderboard / CLOSE
    // taps underneath while it's showing. Returns null when not visible.
    if (!visible) return null;
    return <View style={styles.overlayInline} pointerEvents="box-none">{cardInner}</View>;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      // Android back button / hardware close: go through close() so the
      // fallback is armed at close (not open). fireDone is idempotent.
      onRequestClose={close}
      // iOS: after the fade-out finishes, fire onDone (run-once) AND arm the
      // 800ms fallback in case onDismiss silently fails (New-Arch RN issue).
      onDismiss={onModalDismiss}
    >
      {card}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,.72)", justifyContent: "center", alignItems: "center", padding: 28 },
  // Inline: absoluteFill (all four edges 0) so it fills the parent modal screen
  // regardless of any content-sized wrapper. box-none on the wrapping View lets
  // taps pass through to the leaderboard/CLOSE beneath (the egg is a toast).
  overlayInline: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,.55)", justifyContent: "center", alignItems: "center", padding: 28 },
  card: { width: "100%", maxWidth: 360, backgroundColor: "#1a1a2e", borderColor: "#ffd700", borderWidth: 2, borderRadius: 18, padding: 26, alignItems: "center" },
  emoji: { fontSize: 48, marginBottom: 8 },
  title: { fontSize: 20, fontWeight: "900", textAlign: "center", marginBottom: 10, letterSpacing: 0.5 },
  body: { color: "#c8d0dc", fontSize: 15, textAlign: "center", lineHeight: 22, marginBottom: 6 },
  btn: { borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32, marginTop: 14, alignItems: "center", minWidth: 180 },
  btnText: { color: "#0a0a0a", fontSize: 16, fontWeight: "800" },
});
