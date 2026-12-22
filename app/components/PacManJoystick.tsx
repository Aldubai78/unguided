import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  AppState,
  PanResponder,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import {
  classifyJoystickTouch,
  getJoystickDetentGeometry,
  getJoystickKnobOffset,
  transitionJoystickDetent,
  type JoystickDetent,
} from "../src/pacman/joystick";
import type { Direction } from "../src/pacman/types";

const ARROWS: Record<Direction, string> = {
  up: "▲",
  down: "▼",
  left: "◀",
  right: "▶",
};

function directionTargetPosition(
  direction: Direction,
  size: number,
  targetRadius: number,
  targetOffset: number,
): ViewStyle {
  const center = size / 2;
  const x =
    center +
    (direction === "left" ? -targetOffset : direction === "right" ? targetOffset : 0);
  const y =
    center +
    (direction === "up" ? -targetOffset : direction === "down" ? targetOffset : 0);
  return {
    position: "absolute",
    width: targetRadius * 2,
    height: targetRadius * 2,
    borderRadius: targetRadius,
    left: x - targetRadius,
    top: y - targetRadius,
    alignItems: "center",
    justifyContent: "center",
  };
}

interface PacManJoystickProps {
  size: number;
  enabled: boolean;
  onDirection: (direction: Direction) => void;
}

export default function PacManJoystick({
  size,
  enabled,
  onDirection,
}: PacManJoystickProps) {
  const knob = useRef(new Animated.ValueXY()).current;
  const [activeDirection, setActiveDirection] = useState<Direction | null>(null);
  const activeDirectionRef = useRef<Direction | null>(null);
  const gestureActiveRef = useRef(false);
  const mountedRef = useRef(true);
  const enabledRef = useRef(enabled);
  const sizeRef = useRef(size);
  const onDirectionRef = useRef(onDirection);

  const resetGesture = useCallback(() => {
    if (!mountedRef.current) return;
    gestureActiveRef.current = false;
    activeDirectionRef.current = null;
    setActiveDirection(null);
    knob.stopAnimation();
    Animated.spring(knob, {
      toValue: { x: 0, y: 0 },
      useNativeDriver: true,
      friction: 8,
      tension: 90,
    }).start();
  }, [knob]);

  useLayoutEffect(() => {
    enabledRef.current = enabled;
    onDirectionRef.current = onDirection;
   if (!enabled) resetGesture();
  }, [enabled, onDirection, resetGesture]);
 
  useLayoutEffect(() => {
    sizeRef.current = size;
   resetGesture();
  }, [size, resetGesture]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") resetGesture();
    });
    return () => subscription.remove();
  }, [resetGesture]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      enabledRef.current = false;
      gestureActiveRef.current = false;
      activeDirectionRef.current = null;
      knob.stopAnimation();
    };
  }, [knob]);

  const updateFromTouch = useCallback(
    (locationX: number, locationY: number) => {
      if (!enabledRef.current || !gestureActiveRef.current) return;
      if (!Number.isFinite(locationX) || !Number.isFinite(locationY)) return;

      const currentSize = sizeRef.current;
      const touchedDirection = classifyJoystickTouch(
        locationX,
        locationY,
        currentSize,
      );
      const currentDetent: JoystickDetent =
        activeDirectionRef.current ?? "center";
      const transition = transitionJoystickDetent(
        currentDetent,
        touchedDirection,
      );
      if (transition.directionEvent === null) return;

      activeDirectionRef.current = transition.directionEvent;
      setActiveDirection(transition.directionEvent);
      knob.stopAnimation();
      knob.setValue(
        getJoystickKnobOffset(transition.directionEvent, currentSize),
      );
      onDirectionRef.current(transition.directionEvent);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    },
    [knob],
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => enabledRef.current,
        onMoveShouldSetPanResponder: () => enabledRef.current,
        onPanResponderGrant: (event) => {
          if (
            !enabledRef.current ||
            event.nativeEvent.touches.length > 1
          ) {
            return;
          }
          gestureActiveRef.current = true;
          activeDirectionRef.current = null;
          setActiveDirection(null);
          knob.stopAnimation();
          knob.setValue({ x: 0, y: 0 });
          updateFromTouch(
            event.nativeEvent.locationX,
            event.nativeEvent.locationY,
          );
        },
        onPanResponderMove: (event) => {
          if (event.nativeEvent.touches.length > 1) {
            resetGesture();
            return;
          }
          updateFromTouch(
            event.nativeEvent.locationX,
            event.nativeEvent.locationY,
          );
        },
        onPanResponderRelease: resetGesture,
        onPanResponderTerminate: resetGesture,
        onPanResponderTerminationRequest: () => true,
      }),
    [knob, resetGesture, updateFromTouch],
  );

  const detentGeometry = getJoystickDetentGeometry(size);
  const knobSize = Math.max(44, Math.round(size * 0.24));
  const arrowFontSize = Math.max(
    16,
    Math.round(detentGeometry.directionTargetRadius * 0.9),
  );

  return (
    <View
      testID="pacman-joystick"
      accessibilityLabel="Pac-Man direction joystick"
      style={[
        styles.track,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
      {...panResponder.panHandlers}
    >
      {(["up", "down", "left", "right"] as const).map((direction) => (
        <View
          key={direction}
          pointerEvents="none"
          style={[
            styles.directionTarget,
            directionTargetPosition(
              direction,
              size,
              detentGeometry.directionTargetRadius,
              detentGeometry.directionTargetOffset,
            ),
            activeDirection === direction && styles.directionTargetActive,
          ]}
        >
          <Text
            allowFontScaling={false}
            style={[styles.arrow, { fontSize: arrowFontSize }]}
          >
            {ARROWS[direction]}
          </Text>
        </View>
      ))}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.knob,
          {
            width: knobSize,
            height: knobSize,
            borderRadius: knobSize / 2,
            left: (size - knobSize) / 2,
            top: (size - knobSize) / 2,
            transform: knob.getTranslateTransform(),
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#111",
    borderWidth: 1.5,
    borderColor: "#3333ff",
    overflow: "hidden",
  },
  arrow: {
    color: "#666",
    fontWeight: "900",
    includeFontPadding: false,
    textAlign: "center",
  },
  directionTarget: {
    backgroundColor: "#181818",
    borderWidth: 1,
    borderColor: "#333",
  },
  directionTargetActive: {
    backgroundColor: "#2a2600",
    borderColor: "#ffe600",
  },
  knob: {
    position: "absolute",
    backgroundColor: "#ff0000",
    borderWidth: 2,
    borderColor: "#ff8080",
  },
});
