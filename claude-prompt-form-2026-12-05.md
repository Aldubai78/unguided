# Prompt for Claude — fix the Chamber/leaderboard password form layout

You are advising **Doug**, the coding agent who will **implement** your answer.
Do **not** write files, run commands, or make edits. **Only return the code and
the reasoning.** Doug copies your code into the project and tests it on a real
device. Give him exact, complete, drop-in code blocks he can paste.

## What this is

- **React Native** app (Expo), TypeScript. React Native core only — no new
  dependencies, no external keyboard libraries (e.g. `react-native-keyboard-*`).
- Dark theme. Colors matter: the card is `#1b2440` with white text.
- Two forms share the same underlying component, `FreakConfirm`:
  1. **Chamber entry form** — works correctly. It is a full-screen native
     `<Modal>`, and the password card sits **dead-center** until the password
     field is focused, then **lifts** when the keyboard rises, then **returns
     to center** when the keyboard is dismissed. This is the reference behavior.
  2. **Leaderboard "UPDATE" password form** — **broken.** It renders the same
     `FreakConfirm` in `inline` mode *inside* another open modal (the
     leaderboard modal). When the keyboard rises, the card does **not**
     center/lift — it ends up **below the bottom of the screen, fully under
     the keyboard** (this is what Allen is seeing right now).

## The hard constraint

On **iOS, a second native `<Modal>` cannot be presented over an already-open
`<Modal>`** (silent no-op). That is why the leaderboard form uses `inline` mode:
`FreakConfirm` renders as an **absolutely-positioned `<View>` overlay**, not a
native `<Modal>`, inside the parent leaderboard modal's content tree. The
Chamber form is a top-level `<Modal>` so it has no such restriction — its
`KeyboardAvoidingView` gets a full-screen window to work in. The inline form's
KAV instead resolves against whatever ancestor it's placed in, and that's where
every layout attempt has gone wrong.

## What has already been tried (all failed) — do NOT repeat

The broken form is `<FreakConfirm inline />` inside `WWT10Overlay.tsx`. Three
placements were attempted today:

1. **KAV inside an `absoluteFill` wrapper, nested inside the small centered
   `modalBody` card** (~76% screen height, big `paddingTop`, NOT a flex column)
   → card **pinned high**, not centered, does not lift.
2. **KAV as outer `flex:1` with an `absoluteFill` centered inner View** ("mirror
   Chamber markup") → card **below the bottom of the screen**, fully under the
   keyboard. (This is the current state.)
3. (intermediate) KAV tweaks without moving the parent → no change.

Root cause identified: the KAV's vertical room is bounded by its parent. The
`modalBody` card is too short to give the KAV room to center AND lift. The
"mirror Chamber" attempt moved it to a full-screen sibling, but the card still
lands below the screen — so the `absoluteFill` + KAV combination is the actual
problem, not just the parent size.

## The requirement (definition of done)

Make the **inline** leaderboard form behave **exactly** like the Chamber form:
1. Opens → card **dead-center** in the window (Cancel button tappable).
2. Tap the password field → keyboard rises → card **lifts** so the card +
   keyboard are both visible.
3. Dismiss the keyboard (tap outside / drop) → card **returns to center**.

Constraints:
- Must work on **both iOS and Android**.
- Must work **inside** the already-open leaderboard modal (no second native
  `<Modal>` on iOS).
- Chamber form must **continue to work unchanged** (or keep working if you
  restructure shared code).
- No new dependencies.
- Keep the two-step/two-mode logic (confirm + password + multi-password) of
  `FreakConfirm` intact — you are fixing **layout/keyboard**, not the logic.

## Files & code

### 1) `app/components/FreakConfirm.tsx` (full current source)

```tsx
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
  Platform,
} from "react-native";

export interface FreakConfirmResult {
  ok: boolean;
  password?: string;
  passwords?: string[];
}

export interface FreakConfirmHandle {
  open: (opts: FreakConfirmOpts) => Promise<FreakConfirmResult>;
}

export interface FreakConfirmOpts {
  title?: string;
  body: string;
  okText?: string;
  singleTap?: boolean;
  emoji?: string;
  password?: { label: string; placeholder?: string };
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
  inline?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [armed, setArmed] = useState(false);
  const [title, setTitle] = useState(FREAK_LINES[0]);
  const [body, setBody] = useState("");
  const [emoji, setEmoji] = useState(FREAK_EMOJI[0]);
  const [okText, setOkText] = useState("🔥 Yes, do it");
  const [singleTap, setSingleTap] = useState(false);
  const [pwMode, setPwMode] = useState(false);
  const [pwLabel, setPwLabel] = useState("");
  const [pwPlaceholder, setPwPlaceholder] = useState("");
  const [pwValue, setPwValue] = useState("");
  const [multiPwMode, setMultiPwMode] = useState(false);
  const [multiPwFields, setMultiPwFields] = useState<{ label: string; placeholder?: string }[]>([]);
  const [multiPwValues, setMultiPwValues] = useState<string[]>([]);

  const resolver = useRef<((v: FreakConfirmResult) => void) | null>(null);
  const shake = useRef(new Animated.Value(0)).current;

  const runShake = useCallback(() => {
    shake.setValue(0);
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
        setTitle(opts.title || pick(FREAK_LINES));
        setBody(opts.body || "");
        setEmoji(opts.emoji || pick(FREAK_EMOJI));
        setOkText(opts.okText || "🔥 Yes, do it");
        setArmed(false);
        setSingleTap(!!opts.singleTap);
        setPwMode(!!opts.password);
        setPwLabel(opts.password?.label ?? "");
        setPwPlaceholder(opts.password?.placeholder ?? "password");
        setPwValue("");
        setMultiPwMode(!!opts.passwords);
        setMultiPwFields(opts.passwords ?? []);
        setMultiPwValues((opts.passwords ?? []).map(() => ""));
        resolver.current = resolve;
        setVisible(true);
        requestAnimationFrame(runShake);
      }),
    [runShake]
  );

  const settle = useCallback((v: FreakConfirmResult) => {
    setVisible(false);
    setArmed(false);
    setPwValue("");
    const r = resolver.current;
    resolver.current = null;
    if (Platform.OS === "ios") {
      setTimeout(() => r?.(v), 500);
    } else {
      r?.(v);
    }
  }, []);

  const onOk = useCallback(() => {
    if (singleTap) { settle({ ok: true }); return; }
    if (armed) { settle({ ok: true }); return; }
    setArmed(true);
    runShake();
  }, [singleTap, armed, settle, runShake]);

  const onPwSubmit = useCallback(() => {
    if (!pwValue.trim()) return;
    settle({ ok: true, password: pwValue });
  }, [pwValue, settle]);

  const onMultiPwSubmit = useCallback(() => {
    if (multiPwValues.some((v) => !v.trim())) return;
    settle({ ok: true, passwords: multiPwValues });
  }, [multiPwValues, settle]);

  const ref = useMemo<FreakConfirmHandle>(() => ({ open }), [open]);
  useEffect(() => {
    handle(ref);
    return () => handle(null);
  }, [handle, ref]);

  const cardInner = (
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
                      if (i < multiPwFields.length - 1) return;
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
              <TouchableOpacity style={[styles.btn, styles.ghost]} onPress={() => settle({ ok: false })}>
                <Text style={[styles.btnText, styles.ghostText]}>🏃 No, cancel</Text>
              </TouchableOpacity>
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
  );

  if (inline) {
    return visible ? (
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        <View style={styles.overlayInline} pointerEvents="auto">
          {cardInner}
        </View>
      </KeyboardAvoidingView>
    ) : null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={0}>
        <View style={styles.overlay} pointerEvents={visible ? "auto" : "none"}>
          {cardInner}
        </View>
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
```

### 2) `app/components/WWT10Overlay.tsx` (full current source — the leaderboard form host)

```tsx
// WWT10Overlay — tappable high-score chip + leaderboard modal (SNAKE-WWT10.md).
//
// Two variants:
//   1. Game over (Snake): "WWT10  BEST 297" — tappable, opens modal.
//   2. In-game (Pac-Man): "BEST 297" pill in the header — tappable, opens modal.
//
// Modal content:
//   - Title: "WWT10 LEADERBOARD"
//   - Two tabs: RX | Scaled
//   - Top 10 list (rank, name, score)
//   - "YOU: rank X — score Y" (if you have a score)
//   - "UPDATE" button → FreakConfirm password → submit → green check
//
// W7: ambient sync state (red/green dot + unguided.snake.submitted.*) removed.
// Update/Backup are explicit actions — no ambient sync indicator.
import React, { useState, useCallback } from "react";
import { View, Text, TouchableOpacity, StyleSheet, Modal, ActivityIndicator } from "react-native";
import { api } from "../src/api";
import type { SnakeDifficulty, LeaderboardResult } from "../src/apiTypes";
import { readCache, writeCache, type BoardKey } from "../src/leaderboardCache";
import FreakConfirm, { type FreakConfirmHandle } from "./FreakConfirm";
import { useAuth } from "../src/AuthContext";

import { oneLine, CHROME_MAX_SCALE } from "../src/textFit";
const C = {
  root: "#111",
  chip: "#1a1a1a",
  chipBorder: "#2a2a2a",
  text: "#fff",
  muted: "#888",
  dim: "#666",
  accent: "#4af",
  red: "#f44",
  green: "#4f4",
  modalBg: "#111",
  row: "#1a1a1a",
  rowBorder: "#2a2a2a",
};

export type Board = "snake" | "pacman";

interface Props {
  score: number;
  diff: SnakeDifficulty;
  board?: Board;
  label?: string;
  initialOpen?: boolean;
  onClose?: () => void;
  scoreDigits?: number;
  onOpen?: () => void;
}

export default function WWT10Overlay({ score, diff, board = "snake", label = "WWT10", initialOpen = false, onClose, scoreDigits = 3, onOpen }: Props) {
  const isPacman = board === "pacman";
  const [modalOpen, setModalOpen] = useState(initialOpen);

  const [data, setData] = useState<LeaderboardResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirm, setConfirm] = useState<FreakConfirmHandle | null>(null);
  const { reauth, user, dataVersion } = useAuth();
  const boardKeyFor = useCallback((d: SnakeDifficulty): BoardKey => {
    if (isPacman) return "pacman";
    return d === "scaled" ? "snake.scaled" : "snake.rx";
  }, [isPacman]);
  const mid = user?.member_id ?? null;

  const loadLocal = useCallback((d: SnakeDifficulty) => {
    const cached = readCache(mid, boardKeyFor(d));
    if (cached) {
      setData(cached);
    } else {
      setData({ leaderboard: [], my_rank: null, my_score: 0 });
    }
  }, [mid, boardKeyFor]);

  const loadFromServer = useCallback(async (d: SnakeDifficulty) => {
    setLoading(true);
    try {
      const result = isPacman ? await api.getLeaderboardPacman() : await api.getLeaderboard(d);
      writeCache(mid, boardKeyFor(d), result);
      setData(result);
    } catch {
      const cached = readCache(mid, boardKeyFor(d));
      setData(cached ?? { leaderboard: [], my_rank: null, my_score: 0 });
    } finally {
      setLoading(false);
    }
  }, [mid, boardKeyFor, isPacman]);

  const openModal = useCallback(() => {
    setModalOpen(true);
    loadLocal(diff);
  }, [diff, loadLocal]);

  const handleUpdate = useCallback(async () => {
    if (submitting || !confirm) return;
    setSubmitting(true);
    try {
      const res = await confirm.open({
        title: "UPDATE LEADERBOARD",
        body: "Enter password to sync your score.",
        okText: "SUBMIT",
        password: { label: "Password" },
      });
      if (!res.ok || !res.password) {
        setSubmitting(false);
        return;
      }
      const username = user?.username || "";
      const ok = await reauth(username, res.password);
      if (!ok) {
        setSubmitting(false);
        return;
      }
      const result = isPacman
        ? await api.submitPacmanScore({ score })
        : await api.submitScore({ diff, score });
      setData(result);
      writeCache(mid, boardKeyFor(diff), result);
    } catch {
      const cached = readCache(mid, boardKeyFor(diff));
      setData(cached ?? { leaderboard: [], my_rank: null, my_score: 0 });
    } finally {
      setSubmitting(false);
    }
  }, [submitting, confirm, reauth, diff, score, mid, boardKeyFor, isPacman]);

  React.useEffect(() => {
    if (mid != null) {
      const cached = readCache(mid, boardKeyFor(diff));
      setData(cached ?? { leaderboard: [], my_rank: null, my_score: 0 });
    } else {
      setData(null);
    }
  }, [mid, diff, boardKeyFor]);

  return (
    <>
      <TouchableOpacity
        style={[styles.chip, { borderColor: C.chipBorder }]}
        onPress={() => { onOpen?.(); openModal(); }}
        testID={`wwt10-chip-${diff}`}
      >
        <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.chipLabel}>{label}</Text>
        <Text maxFontSizeMultiplier={CHROME_MAX_SCALE} style={styles.chipScore}>{String(score).padStart(scoreDigits, "0")}</Text>
      </TouchableOpacity>

      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { setModalOpen(false); onClose?.(); }}
      >
        <View style={styles.modalBack}>
          <View style={styles.modalBody}>
            <Text {...oneLine} style={styles.modalTitle}>
              {isPacman ? "🟡 Pac-Man World Wide" : "🐍 World Wide Top 10"}
            </Text>
            <Text style={styles.modalSub}>
              LEADERBOARD · {isPacman ? "TOP 10" : (diff === "rx" ? "RX" : "SCALED")}
            </Text>

            <View style={styles.list}>
              {loading ? (
                <ActivityIndicator color={C.accent} style={styles.spinner} />
              ) : (
                (() => {
                  const rows: { rank: number; name: string; score: number; isYou: boolean }[] = [];
                  const serverRows = data?.leaderboard || [];
                  const hasServer = serverRows.length > 0;

                  const youName = user?.display_name || user?.username || "YOU";

                  if (!hasServer) {
                    rows.push({ rank: 1, name: youName, score, isYou: true });
                    for (let i = 2; i <= 10; i++) {
                      rows.push({ rank: i, name: "—", score: 0, isYou: false });
                    }
                  } else {
                    const myRow = serverRows.find((r) => r.name === youName);
                    const myRank = myRow ? myRow.rank : (data!.my_rank || 0);

                    if (myRank >= 1 && myRank <= 10) {
                      serverRows.forEach((r) =>
                        rows.push({ rank: r.rank, name: r.name, score: r.score, isYou: r.name === youName })
                      );
                      while (rows.length < 10) {
                        rows.push({ rank: rows.length + 1, name: "—", score: 0, isYou: false });
                      }
                    } else {
                      const others = serverRows.slice(0, 9);
                      others.forEach((r) => rows.push({ rank: r.rank, name: r.name, score: r.score, isYou: false }));
                      while (rows.length < 9) {
                        rows.push({ rank: rows.length + 1, name: "—", score: 0, isYou: false });
                      }
                      rows.push({ rank: myRank || 11, name: youName, score: myRow?.score ?? score, isYou: true });
                    }
                  }

                  return rows.slice(0, 10).map((row) => (
                    <View key={row.rank} style={[styles.row, row.isYou && styles.youRow]}>
                      <Text {...oneLine} style={[styles.rowRank, row.isYou && styles.youText]}>{`#${row.rank}`}</Text>
                      <Text numberOfLines={1} style={[styles.rowName, row.isYou && styles.youText]}>{row.name}</Text>
                      <Text style={[styles.rowScore, row.isYou && styles.youText]}>{String(row.score).padStart(3, "0")}</Text>
                    </View>
                  ));
                })()
              )}
            </View>

            <TouchableOpacity
              style={[styles.updateBtn, (submitting || score === 0) && styles.updateBtnDisabled]}
              disabled={submitting || score === 0}
              onPress={handleUpdate}
              testID="wwt10-update"
            >
              <Text style={styles.updateText}>
                {submitting ? "SYNCING…" : "UPDATE"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => { setModalOpen(false); onClose?.(); }}
              testID="wwt10-close"
            >
              <Text style={styles.closeText}>CLOSE</Text>
            </TouchableOpacity>
          </View>

          {/* Password prompt rendered INLINE. On iOS a second <Modal> cannot be
              presented over an open one (silent no-op), so FreakConfirm uses the
              inline overlay mode — an absolutely-positioned View, not a native Modal.

              ⚠️ SIBLING of the small centered `modalBody` card, NOT a child of it.
              `modalBody` is only ~76% screen height with a big paddingTop and is
              not a flex column, so nesting the form inside it left the form's
              KeyboardAvoidingView with no room to shift the card — it rendered below
              the bottom of the screen, fully covered by the keyboard. Covering the
              full-screen `modalBack` (like Chamber's full-screen <Modal>) gives the
              KAV real room to center the card, lift it on keyboard, drop it back. */}
          <FreakConfirm handle={setConfirm} inline />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
  },
  chipLabel: { color: C.muted, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  chipScore: { color: C.text, fontSize: 13, fontWeight: "800" },
  modalBack: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalBody: {
    backgroundColor: C.modalBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.chipBorder,
    padding: 20,
    width: "100%",
    maxWidth: 400,
  },
  modalTitle: { color: C.text, fontSize: 18, fontWeight: "800", letterSpacing: 2, textAlign: "center" },
  modalSub: { color: C.muted, fontSize: 11, fontWeight: "700", letterSpacing: 3, textAlign: "center", marginTop: 2, marginBottom: 16 },
  tabs: { flexDirection: "row", gap: 8, marginBottom: 12 },
  list: { gap: 4, marginBottom: 12, maxHeight: 380 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: C.row,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: C.rowBorder,
  },
  rowRank: { color: C.accent, fontSize: 12, fontWeight: "700", width: 32 },
  rowName: { color: C.text, fontSize: 13, flex: 1 },
  rowScore: { color: C.text, fontSize: 14, fontWeight: "800" },
  empty: { color: C.dim, fontSize: 13, textAlign: "center", paddingVertical: 12 },
  spinner: { paddingVertical: 12 },
  youRow: { backgroundColor: "rgba(74,175,255,0.12)" },
  youText: { color: C.accent, fontWeight: "800" },
  updateBtn: {
    backgroundColor: C.accent,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    marginBottom: 8,
  },
  updateBtnDisabled: { opacity: 0.4 },
  updateText: { color: "#0d0d0d", fontSize: 14, fontWeight: "800", letterSpacing: 2 },
  closeBtn: { backgroundColor: "transparent", paddingVertical: 8, alignItems: "center" },
  closeText: { color: C.dim, fontSize: 12, letterSpacing: 2 },
});
```

### 3) `app/components/ChamberEntryOverlay.tsx` — the WORKING reference (full source)

This is the full-screen `<Modal>` that centers its card, lifts on keyboard, and
returns to center. It does NOT contain a `TextInput` itself (the password field
lives in a separate password modal it hands off to), but it is the reference for
**how a full-screen modal + KAV centers and shifts content correctly.** Study
its `<Modal transparent={false}>` + `styles.root { flex:1, justifyContent:center,
alignItems:center }` pattern.

```tsx
import React, { forwardRef, useImperativeHandle, useRef, useCallback } from "react";
import { View, Text, Modal, StyleSheet, Animated, Easing } from "react-native";
import { colors } from "../src/theme";

export interface ChamberEntryHandle {
  open: (reauthPromise: Promise<boolean>) => Promise<{ ok: boolean }>;
}
interface Props { handle: (h: ChamberEntryHandle) => void; }

const MSG_HOLD_MS = 600;
const FADE_IN_MS = 300;
const FADE_OUT_MS = 200;

const ChamberEntryOverlayInner = forwardRef<ChamberEntryHandle, Props>(
  ({ handle }, _ref) => {
    const [visible, setVisible] = React.useState(false);
    const [msgIndex, setMsgIndex] = React.useState(0);
    const [phase, setPhase] = React.useState<"descent" | "result">("descent");
    const [result, setResult] = React.useState<"success" | "fail">("success");

    const opacity = useRef(new Animated.Value(0)).current;
    const translateY = useRef(new Animated.Value(20)).current;

    const cancelled = useRef(false);
    const sequenceStarted = useRef(false);
    const pendingPromise = useRef<Promise<boolean> | null>(null);
    const resolverRef = useRef<((v: { ok: boolean }) => void) | null>(null);

    // ... (message-play loop omitted for brevity; it only drives the emoji/text
    // animation, not the layout). The layout that matters is the return below:

    useImperativeHandle(_ref, () => ({ open }), []);

    React.useEffect(() => {
      handle({ open: async () => ({ ok: false }) });
      return () => { handle({ open: async () => ({ ok: false }) }); };
    }, [handle]);

    return (
      <Modal visible={visible} transparent={false} animationType="fade">
        <View style={styles.root}>
          <Animated.View
            style={[
              styles.msgWrap,
              { opacity, transform: [{ translateY }] },
            ]}
          >
            {/* emoji / text / sub rendered here */}
          </Animated.View>
        </View>
      </Modal>
    );
  }
);
const ChamberEntryOverlay = React.memo(ChamberEntryOverlayInner);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#0a0a0a",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  msgWrap: { alignItems: "center", justifyContent: "center" },
  emoji: { fontSize: 48, marginBottom: 20 },
  text: { color: "#4af", fontSize: 22, fontWeight: "700", textAlign: "center", lineHeight: 32 },
  sub: { color: "#888", fontSize: 14, fontWeight: "500", marginTop: 12, textAlign: "center", fontStyle: "italic" },
});
export default ChamberEntryOverlay;
```

## What I need from you

1. **The exact, complete code** for the fixed inline password form. Give me full
   `FreakConfirm.tsx` (or at minimum the `inline` return block + styles) and any
   needed change to `WWT10Overlay.tsx`. Complete code blocks, not diffs, so I can
   paste directly.
2. **A 2–3 sentence explanation** of *why* your layout centers + lifts +
   returns correctly where the `absoluteFill` + `flex:1` KAV attempts failed. I
   want to understand the mechanism so I'm not shipping a fix that works by luck.
3. **Which of the three failed patterns you're explicitly avoiding** and how
   yours differs.
4. **Any risk to the Chamber form** (if you touch shared code) and how to
   verify it still works.

I will implement exactly what you give and test on a real Android device. If
there's a choice between "simple and obviously correct" and "clever," give me
the simple one.
