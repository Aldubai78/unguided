// SavedModal — the reusable "✓ done" confirmation overlay.
//
// One look, many uses:
//   - Enter Workout (S3):  "Saved locally"  -> button "Back to home" -> goBack()
//   - Profile (S7):        "Done"           -> button "OK"           -> stay on Profile
//
// It is a SUCCESS beat only. It must be dismissed by tapping the button
// (no auto-dismiss, no backdrop-tap-close) — the caller decides what onOK does
// (navigate away, or just close). Pass check="error" to render a red ✕ instead
// of a green ✓ when the same layout needs to surface a failure.
import React, { useCallback, useEffect, useRef } from "react";
import { View, Text, TouchableOpacity, Modal, StyleSheet, Platform } from "react-native";

interface SavedModalProps {
  visible: boolean;
  title: string;
  sub?: string;
  buttonLabel?: string;
  check?: "ok" | "error";
  onOK: () => void;
  /**
   * Fired when the Modal has FINISHED dismissing. iOS: from <Modal onDismiss>
   * (after fade-out) OR an 800ms fallback timer (iOS onDismiss can silently
   * fail to fire on some RN / New-Architecture versions — without the fallback
   * a caller waiting for this would hang forever). Android: fired immediately
   * from every close path (button, back, tap-outside). Callers that open ANOTHER
   * overlay in response (e.g. the EggToast) should do it HERE, not from onOK —
   * opening a second <Modal> while this one is still up blanked iOS (Bug 1).
   */
  onDismissed?: () => void;
}

export default function SavedModal({
  visible,
  title,
  sub,
  buttonLabel = "OK",
  check = "ok",
  onOK,
  onDismissed,
}: SavedModalProps) {
  // Run-once guard for the dismissed callback: onDismiss and the 800ms fallback
  // both call fire(), but it must only actually fire once per dismissal.
  const firedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  };

  const fire = useCallback(() => {
    if (firedRef.current) return; // run-once
    firedRef.current = true;
    clearTimer();
    onDismissed?.();
  }, [onDismissed]);

  // When the modal opens: reset the run-once guard AND clear any stale fallback
  // timer from a fast close→reopen within 800ms (otherwise the old timer could
  // fire onDismissed while the NEW popup is on screen — opening the egg over it).
  useEffect(() => {
    if (visible) {
      firedRef.current = false;
      clearTimer();
    }
  }, [visible]);
  // Clear the fallback timer on unmount so it can't fire after the component is
  // gone (and fire a stale onDismissed).
  useEffect(() => () => { clearTimer(); }, []);

  // iOS close path is the button (onOK). Start the 800ms fallback timer here in
  // case <Modal onDismiss> silently fails to fire (a known RN / New-Arch issue).
  // onDismiss={fire} clears the timer when it does fire. Android fires directly.
  const handleOK = () => {
    onOK();
    if (Platform.OS === "ios") {
      clearTimer();
      timerRef.current = setTimeout(fire, 800);
    } else {
      fire(); // Android: no onDismiss — fire immediately from the close action
    }
  };
  // Android back button / tap-outside: fire immediately (no onDismiss there).
  const handleRequestClose = () => {
    if (Platform.OS === "android") fire();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onDismiss={fire}
      onRequestClose={handleRequestClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={[styles.check, check === "error" && styles.checkErr]}>
            {check === "error" ? "✕" : "✓"}
          </Text>
          <Text style={styles.title}>{title}</Text>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
          <TouchableOpacity style={styles.btn} onPress={onOK}>
            <Text style={styles.btnText}>{buttonLabel}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.72)",
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#1a1a1a",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#2a2a2a",
    paddingVertical: 28,
    paddingHorizontal: 24,
    alignItems: "center",
  },
  check: { color: "#5ad07a", fontSize: 52, lineHeight: 56, marginBottom: 6 },
  checkErr: { color: "#f56" },
  title: { color: "#fff", fontSize: 20, fontWeight: "700", marginBottom: 4, textAlign: "center" },
  sub: { color: "#888", fontSize: 13, marginBottom: 22, textAlign: "center" },
  btn: {
    alignSelf: "stretch",
    backgroundColor: "#4af",
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: "center",
  },
  btnText: { color: "#04121f", fontSize: 16, fontWeight: "700" },
});
