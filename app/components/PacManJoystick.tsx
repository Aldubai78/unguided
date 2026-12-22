import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  AppState,
  PanResponder,
  StyleSheet,
  Text,
  View,
  type TextStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import { classifyJoystickVector } from "../src/pacman/joystick";
import type { Direction } from "../src/pacman/types";

const ARROWS: Record<Direction, string> = {
  up: "▲",
  down: "▼",
  left: "◀",
  right: "▶",
};

function arrowPosition(
  direction: Direction,
  size: number,
  arrowSize: number,
  offset: number,
): TextStyle {
  const cross = (size - arrowSize) / 2;
  const base: TextStyle = {
    width: arrowSize,
    height: arrowSize,
    textAlign: "center",
  };
  switch (direction) {
    case "up":
      return { ...base, top: offset, left: cross };
    case "down":
      return { ...base, bottom: offset, left: cross };
    case "left":
      return { ...base, top: cross, left: offset };
    case "right":
      return { ...base, top: cross, right: offset };
  }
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
  const enabledRef = useRef(enabled);
  const sizeRef = useRef(size);
  const onDirectionRef = useRef(onDirection);

  const resetGesture = useCallback(() => {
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

  useEffect(() => {
    onDirectionRef.current = onDirection;
  }, [onDirection]);

  useEffect(() => {
    enabledRef.current = enabled;
    if (!enabled) resetGesture();
  }, [enabled, resetGesture]);

  useEffect(() => {
    if (sizeRef.current !== size) {
      sizeRef.current = size;
      resetGesture();
    }
  }, [size, resetGesture]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") resetGesture();
    });
    return () => subscription.remove();
  }, [resetGesture]);

  useEffect(() => () => knob.stopAnimation(), [knob]);

  const updateFromTouch = useCallback(
    (locationX: number, locationY: number) => {
      if (!enabledRef.current || !gestureActiveRef.current) return;
      if (!Number.isFinite(locationX) || !Number.isFinite(locationY)) return;

      const currentSize = sizeRef.current;
      const knobSize = Math.max(44, Math.round(currentSize * 0.28));
      const maxTravel = Math.max(24, (currentSize - knobSize) / 2 - 8);
      const dx = locationX - currentSize / 2;
      const dy = locationY - currentSize / 2;
      const distance = Math.hypot(dx, dy);
      const clampScale = distance > maxTravel ? maxTravel / distance : 1;

      knob.setValue({ x: dx * clampScale, y: dy * clampScale });

      const reading = classifyJoystickVector(dx, dy, maxTravel);
      if (reading.direction === null) {
        if (activeDirectionRef.current !== null) {
          activeDirectionRef.current = null;
          setActiveDirection(null);
        }
        return;
      }

      if (activeDirectionRef.current === reading.direction) return;

      activeDirectionRef.current = reading.direction;
      setActiveDirection(reading.direction);
      onDirectionRef.current(reading.direction);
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

  const knobSize = Math.max(44, Math.round(size * 0.28));
  const arrowSize = Math.max(18, Math.round(size * 0.16));
  const arrowOffset = Math.max(6, Math.round(size * 0.06));
  const arrowFontSize = Math.max(16, Math.round(size * 0.14));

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
        <Text
          key={direction}
          pointerEvents="none"
          allowFontScaling={false}
          style={[
            styles.arrow,
            arrowPosition(direction, size, arrowSize, arrowOffset),
            { fontSize: arrowFontSize },
            activeDirection === direction && styles.arrowActive,
          ]}
        >
          {ARROWS[direction]}
        </Text>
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
    position: "absolute",
    color: "#666",
    fontWeight: "900",
    includeFontPadding: false,
  },
  arrowActive: { color: "#ffe600" },
  knob: {
    position: "absolute",
    backgroundColor: "#ff0000",
    borderWidth: 2,
    borderColor: "#ff8080",
  },
});
