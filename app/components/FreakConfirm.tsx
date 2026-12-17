// FreakConfirm — the reusable two-step "ARE YOU FREAKING SURE?" danger modal.
//
// Ported from the GymForge (8002) web `gfConfirm` pattern. It is NOT a
// single-tap confirm: the danger button must be TAPPED TWICE.
//   tap 1 -> arms (text flips to "🔥 FREAKING CONFIRM", card shakes)
//   tap 2 -> fires `onConfirm`
// Cancel / tap-outside / navigate-away disarms. A random title + emoji each
// open keeps the tone alive (the 8002 GF_CONFIRM_LINES / EMOJI arrays).
//
// Usage:
//   const [confirm, setConfirm] = useState<FreakConfirmHandle | null>(null);
//   <FreakConfirm handle={setConfirm} />
//   ...
//   const ok = await confirm?.open({ title: "...", body: "...", okText: "🔥 ..." });
//   if (ok) { /* do the destructive thing */ }
//
// open() returns a Promise<boolean> that resolves true on armed-confirm, false
// on cancel. The component owns the animation; it cleans up on unmount.
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Animated,
  Easing,
  StyleSheet,
  TextInput,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
} from "react-native";
import * as Haptics from "expo-haptics";

export interface FreakConfirmResult {
  /** true = user confirmed (or, in password mode, submitted a password). */
  ok: boolean;
  /** Password entered in password mode (empty string otherwise). */
  password?: string;
  /** Passwords entered in multi-password mode (in field order). */
  passwords?: string[];
}

export interface FreakConfirmHandle {
  open: (opts: FreakConfirmOpts) => Promise<FreakConfirmResult>;
}

export interface FreakConfirmOpts {
  /** Title line. Random freakin' line if omitted. */
  title?: string;
  /** The consequence / prompt. Required. */
  body: string;
  /** Armed-state / confirm label. Defaults to "🔥 Yes, do it". */
  okText?: string;
  /**
   * Fire on the FIRST tap (no arm-and-shake two-tap). Use for non-destructive
   * "are you ready?" / "last chance" gates that are really just one click. The
   * default (two-tap: tap 1 arms + shakes, tap 2 fires) is for destructive acts.
   */
  singleTap?: boolean;
  /**
   * Hide the "No, cancel" ghost button. Informational modals (CHECK-IN FAILED,
   * CAN'T REACH THE SERVER, SERVER CHECK FAILED): OK is the only sensible
   * action — cancel does the same thing (Allen 13:49). Default false.
   */
  hideCancel?: boolean;
  /** Emoji above the title. Random if omitted. */
  emoji?: string;
  /**
   * PASSWORD MODE: instead of the two-tap arm-and-strike, render a secure
   * password field + a single "submit" button. open() resolves with the typed
   * password (ok=true) or {ok:false} on cancel. Used for the Backup/Restore
   * 401 "session expired — log in to the server to continue" flow.
   */
  password?: { label: string; placeholder?: string };
  /**
   * MULTI-PASSWORD MODE: render multiple secure password fields (e.g.
   * change-password: current, new, confirm). open() resolves with an
   * `FreakConfirmResult` where `passwords` is an array of the typed values
   * in order. All fields must be non-empty to submit.
   */
  passwords?: { label: string; placeholder?: string }[];
}

const FREAK_LINES = [
  "ARE YOU FREAKING SURE?",
  "WAIT. HOLD ON. WHAT?",
  "FREAKING SERIOUSLY?",
  "ARE YOU *ABSOLUTELY* CERTAIN?",
  "REALLY? GONNA DO IT?",
  "THINK ABOUT THAT. FREAKING THINK.",
];
const FREAK_EMOJI = ["😱", "🤯", "🚨", "⚠️", "😰", "💀"];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export default function FreakConfirm({
  handle,
  inline = false,
}: {
  handle: (h: FreakConfirmHandle | null) => void;
  /**
   * inline=true: render as an absolutely-positioned View overlay instead of a
   * <Modal>. Use this when FreakConfirm must be shown WHILE another <Modal> is
   * already open (e.g. inside a leaderboard modal). iOS refuses to present a
   * second native Modal over an open one (silent no-op), so the inline overlay
   * avoids the conflict entirely. The overlay must be rendered INSIDE the parent
   * modal's content tree so it's a child View, not a sibling Modal.
   */
  inline?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [armed, setArmed] = useState(false);
  const [title, setTitle] = useState(FREAK_LINES[0]);
  const [body, setBody] = useState("");
  const [emoji, setEmoji] = useState(FREAK_EMOJI[0]);
  const [okText, setOkText] = useState("🔥 Yes, do it");
  // singleTap: fire on the first press (no arm-and-shake). Non-destructive gates.
  const [singleTap, setSingleTap] = useState(false);
  // hideCancel: informational modals render OK-only (no ghost cancel).
  const [hideCancel, setHideCancel] = useState(false);
  // Password-mode state (single + multi).
  const [pwMode, setPwMode] = useState(false);
  const [pwLabel, setPwLabel] = useState("");
  const [pwPlaceholder, setPwPlaceholder] = useState("");
  const [pwValue, setPwValue] = useState("");
  const [multiPwMode, setMultiPwMode] = useState(false);
  const [multiPwFields, setMultiPwFields] = useState<{ label: string; placeholder?: string }[]>([]);
  const [multiPwValues, setMultiPwValues] = useState<string[]>([]);

  // Inline mode only: track keyboard height ourselves (no KAV).
  // Edge-to-edge (SDK 54) means the window does not resize, so the reported
  // keyboard height == the amount of screen it covers.
  const [kbHeight, setKbHeight] = useState(0);
  useEffect(() => {
    if (!inline || !visible) return;
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const already = Keyboard.metrics();          // keyboard may already be up
    if (already) setKbHeight(already.height);
    const s = Keyboard.addListener(showEvt, (e) => setKbHeight(e.endCoordinates.height));
    const h = Keyboard.addListener(hideEvt, () => setKbHeight(0));
    return () => { s.remove(); h.remove(); setKbHeight(0); };
  }, [inline, visible]);

  // Resolve the pending open() promise when the dialog settles.
  const resolver = useRef<((v: FreakConfirmResult) => void) | null>(null);
  // Shake animation value (horizontal nudge that reads like the 8002 keyframe).
  const shake = useRef(new Animated.Value(0)).current;

  const runShake = useCallback(() => {
    shake.setValue(0);
    // Haptic buzz synced to the shake (Allen 2026-12-14): medium impact so
    // the arm-shake reads as a physical "warning" nudge. No-op on web/sim;
    // real devices in a native build only (NOT Expo Go).
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    // A short, decaying left-right nudge. Reads as the web "ogshake" in RN.
    Animated.sequence([
      Animated.timing(shake, { toValue: -9, duration: 70, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 8, duration: 70, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -6, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 4, duration: 60, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 60, useNativeDriver: true, easing: Easing.out(Easing.ease) }),
    ]).start();
  }, [shake]);

  const open = useCallback(
    (opts: FreakConfirmOpts) =>
      new Promise<FreakConfirmResult>((resolve) => {
        settleGuard.current = false; // re-arm for this open
        clearSettleTimer();            // kill any stale fallback from a fast close
        finishRef.current = null;
        setTitle(opts.title || pick(FREAK_LINES));
        setBody(opts.body || "");
        setEmoji(opts.emoji || pick(FREAK_EMOJI));
        setOkText(opts.okText || "🔥 Yes, do it");
        setArmed(false);
        setSingleTap(!!opts.singleTap);
        setHideCancel(!!opts.hideCancel);
        setPwMode(!!opts.password);
        setPwLabel(opts.password?.label ?? "");
        setPwPlaceholder(opts.password?.placeholder ?? "password");
        setPwValue("");
        setMultiPwMode(!!opts.passwords);
        setMultiPwFields(opts.passwords ?? []);
        setMultiPwValues((opts.passwords ?? []).map(() => ""));
        resolver.current = resolve;
        setVisible(true);
        // Shake on open (next frame so a re-open re-triggers it).
        requestAnimationFrame(runShake);
      }),
    [runShake]
  );

  // Run-once guard for the open() promise: on iOS we resolve from BOTH the
  // onDismiss path and a 800ms fallback timer (iOS onDismiss can silently fail
  // to fire on some RN / New-Arch versions — without the fallback the promise
  // hangs forever: chamber never opens, leaderboard stuck on SYNCING). Whichever
  // fires first wins; the guard makes the second a no-op. Inline mode has no
  // <Modal> at all, so it resolves immediately (no onDismiss, no fallback needed).
  const settleGuard = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The run-once finish() for the current open(), kept in a ref so the
  // <Modal onDismiss> can call it when the close animation completes (iOS).
  const finishRef = useRef<(() => void) | null>(null);
  // Clear any pending fallback timer. Called on open, on finish, on unmount —
  // so a stale timer from a fast close→reopen within 800ms can never resolve
  // the NEW prompt with the OLD result.
  const clearSettleTimer = useCallback(() => {
    if (settleTimer.current) { clearTimeout(settleTimer.current); settleTimer.current = null; }
  }, []);

  const settle = useCallback((v: FreakConfirmResult) => {
    setVisible(false);
    setArmed(false);
    setPwValue("");
    const r = resolver.current;
    resolver.current = null;
    if (!r) return;
    const finish = () => {
      if (settleGuard.current) return; // run-once
      settleGuard.current = true;
      clearSettleTimer();
      finishRef.current = null;
      r(v);
    };
    finishRef.current = finish; // wire to <Modal onDismiss>
    if (Platform.OS === "ios" && !inline) {
      // iOS: a new native screen (document picker, share sheet) cannot be
      // presented while a Modal's close animation is still playing — iOS
      // silently refuses it, leaving the native picker lock stuck ("Different
      // document picking in progress") until reload. Resolve AFTER the close
      // animation. onDismiss (wired in the <Modal> below) fires it when the
      // animation actually completes; the 800ms timer is the fallback if
      // onDismiss never fires. 800ms > the 500ms fade so we never cut it short.
      settleGuard.current = false;
      clearSettleTimer();
      settleTimer.current = setTimeout(finish, 800);
    } else {
      // Android (no onDismiss) and inline mode: resolve immediately.
      settleGuard.current = false;
      finish();
    }
  }, [inline, clearSettleTimer]);

  const onOk = useCallback(() => {
    if (singleTap) {
      settle({ ok: true }); // one tap -> fire (no arm-and-shake)
      return;
    }
    if (armed) {
      settle({ ok: true }); // second tap -> fire
      return;
    }
    setArmed(true); // first tap -> arm + shake (+ haptic via runShake)
    runShake();
  }, [singleTap, armed, settle, runShake]);

  // Password-mode submit: require a non-empty password, then resolve with it.
  const onPwSubmit = useCallback(() => {
    if (!pwValue.trim()) return; // can't submit empty
    settle({ ok: true, password: pwValue });
  }, [pwValue, settle]);

  // Multi-password submit: require ALL fields non-empty, resolve with the array.
  const onMultiPwSubmit = useCallback(() => {
    if (multiPwValues.some((v) => !v.trim())) return;
    settle({ ok: true, passwords: multiPwValues });
  }, [multiPwValues, settle]);

  // Expose the handle to the parent; null it on unmount.
  const ref = useMemo<FreakConfirmHandle>(() => ({ open }), [open]);
  useEffect(() => {
    handle(ref);
    return () => handle(null);
  }, [handle, ref]);
  // Clear the fallback timer on unmount so it can't fire after the component is
  // gone (and resolve a stale prompt / crash on a null resolver).
  useEffect(() => () => { clearSettleTimer(); }, [clearSettleTimer]);

  const cardContent = (
        <View
          style={
            inline
              ? [styles.overlayInline, { paddingBottom: 28 + kbHeight }]
              : styles.overlay
          }
          pointerEvents={visible ? "auto" : "none"}

        >
          <Animated.View
            style={[styles.card, { transform: [{ translateX: shake }] }]}
          >
          <Text style={styles.emoji}>{emoji}</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.body}>{body}</Text>
          {multiPwMode ? (
            <View style={styles.pwcol}>
              {multiPwFields.map((f, i) => (
                <React.Fragment key={i}>
                  <Text style={styles.pwLabel}>{f.label}</Text>
                  <TextInput
                    style={styles.pwInput}
                    value={multiPwValues[i]}
                    onChangeText={(t) => {
                      const next = [...multiPwValues];
                      next[i] = t;
                      setMultiPwValues(next);
                    }}
                    secureTextEntry
                    autoFocus={i === 0}
                    placeholder={f.placeholder ?? "password"}
                    placeholderTextColor="#5a6b82"
                    testID={`freak-pw-multi-${i}`}
                    onSubmitEditing={() => {
                      if (i < multiPwFields.length - 1) return; // last field submits
                    }}
                  />
                </React.Fragment>
              ))}
              <View style={styles.btnrow}>
                <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => settle({ ok: false })}>
                  <Text style={[styles.btnText, styles.ghostText]}>🏃 No, cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, styles.danger, multiPwValues.some((v) => !v.trim()) && styles.btnDisabled]}
                  onPress={onMultiPwSubmit}
                  testID="freak-pw-multi-submit"
                >
                  <Text style={styles.btnText}>{okText || "🔑 Update"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : pwMode ? (
            <View style={styles.pwcol}>
              <Text style={styles.pwLabel}>{pwLabel}</Text>
              <TextInput
                style={styles.pwInput}
                value={pwValue}
                onChangeText={setPwValue}
                secureTextEntry
                autoFocus
                placeholder={pwPlaceholder}
                placeholderTextColor="#5a6b82"
                testID="freak-pw-input"
                onSubmitEditing={onPwSubmit}
              />
              <View style={styles.btnrow}>
                <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => settle({ ok: false })}>
                  <Text style={[styles.btnText, styles.ghostText]}>🏃 No, cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, styles.danger, !pwValue.trim() && styles.btnDisabled]}
                  onPress={onPwSubmit}
                  testID="freak-pw-submit"
                >
                  <Text style={styles.btnText}>{okText || "🔐 Log in & retry"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.btnrow}>
              {!hideCancel && (
                <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => settle({ ok: false })}>
                  <Text style={[styles.btnText, styles.ghostText]}>🏃 No, cancel</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={[
                  styles.btn,
                  styles.danger,
                  armed && styles.dangerArmed,
                ]}
                onPress={onOk}
                testID="freak-confirm-ok"
              >
                <Text style={styles.btnText}>
                  {armed ? "🔥 FREAKING CONFIRM" : okText}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          </Animated.View>
        </View>
  );

  if (inline) {
    // Inline overlay: no <Modal> wrapper. Must be rendered inside the parent
    // modal's content tree. Returns null when not visible (zero cost).
    //
    // KEYBOARD (2026-12-05 v2): no KAV. The overlay is a full-screen flex box
    // with justifyContent: "center", so setting paddingBottom to the keyboard
    // height re-centers the card in the space left above the keyboard. No frame
    // measuring, no offset to tune. Works on edge-to-edge SDK 54 where the
    // window doesn't resize when the keyboard opens.
    return visible ? cardContent : null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onDismiss={() => finishRef.current?.()}
    >
      {/* Modal is a separate Android window — needs its own KAV.
          Parent KAV in App.tsx doesn't reach into Modal. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={0}>
        {cardContent}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,.62)", justifyContent: "center", alignItems: "center", padding: 28 },
  overlayInline: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,.62)", justifyContent: "center", alignItems: "center", padding: 28 },

  card: { width: "100%", maxWidth: 380, backgroundColor: "#1b2440", borderColor: "rgba(255,255,255,.15)", borderWidth: 1, borderRadius: 16, padding: 22, alignItems: "center" },
  emoji: { fontSize: 40, marginBottom: 10, textAlign: "center" },
  title: { color: "#fff", fontSize: 19, fontWeight: "800", textAlign: "center", marginBottom: 12, lineHeight: 24 },
  body: { color: "#9fb3c8", fontSize: 14, textAlign: "center", lineHeight: 21, marginBottom: 6 },
  btnrow: { flexDirection: "row", gap: 12, marginTop: 18, alignSelf: "stretch" },
  btn: { flex: 1, borderRadius: 10, paddingVertical: 14, paddingHorizontal: 10, alignItems: "center", borderWidth: 1, borderColor: "rgba(255,255,255,.15)" },
  ghost: { backgroundColor: "transparent" },
  ghostText: { color: "#9fb3c8", fontSize: 14, fontWeight: "600" },
  danger: { backgroundColor: "#c0392b", borderColor: "#c0392b" },
  dangerArmed: { backgroundColor: "#a93226", borderColor: "#f55" },
  btnText: { color: "#fff", fontSize: 15, fontWeight: "700", textAlign: "center" },
  btnDisabled: { backgroundColor: "#5a3a34", borderColor: "#5a3a34", opacity: 0.8 },
  pwcol: { alignSelf: "stretch", marginTop: 6 },
  pwLabel: { color: "#9fb3c8", fontSize: 13, textAlign: "left", marginBottom: 8, lineHeight: 19 },
  pwInput: { backgroundColor: "#0f1730", borderColor: "rgba(255,255,255,.15)", borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 13, color: "#fff", fontSize: 15, marginBottom: 4 },
});
