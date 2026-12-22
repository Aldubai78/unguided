import type { Direction } from "./types.ts";

export type JoystickZone = "center" | "dead" | "active";

export interface JoystickReading {
  zone: JoystickZone;
  direction: Direction | null;
}

// Approved starting geometry (Allen, 2026-12-22):
// - center dead zone: 20% of maximum travel
// - active cardinal sectors: +/-30 degrees around each cardinal axis
// - the remaining 30-degree sectors between cardinals are diagonal dead zones
export const JOYSTICK_GEOMETRY = {
  centerDeadZoneRatio: 0.2,
  cardinalActiveHalfAngleDeg: 30,
  diagonalDeadZoneHalfAngleDeg: 15,
} as const;

const CARDINALS: readonly Direction[] = ["right", "down", "left", "up"];
const ANGLE_EPSILON_DEG = 1e-9;

/**
 * Classify a knob displacement in screen coordinates (positive y points down).
 * Distance beyond maxTravel does not change the selected direction; UI code can
 * clamp the visual knob position separately.
 */
export function classifyJoystickVector(
  dx: number,
  dy: number,
  maxTravel: number,
): JoystickReading {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    throw new RangeError("Joystick displacement must be finite");
  }
  if (!Number.isFinite(maxTravel) || maxTravel <= 0) {
    throw new RangeError("Joystick maxTravel must be a positive finite number");
  }

  const distance = Math.hypot(dx, dy);
  if (distance <= maxTravel * JOYSTICK_GEOMETRY.centerDeadZoneRatio) {
    return { zone: "center", direction: null };
  }

  // Screen coordinates: right=0°, down=90°, left=180°, up=270°.
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  const sector = Math.round(angle / 90) % CARDINALS.length;
  const direction = CARDINALS[sector];
  if (direction === undefined) {
    throw new RangeError("Invalid joystick sector");
  }

  const rawDistance = Math.abs(angle - sector * 90);
  const distanceToCardinal = Math.min(rawDistance, 360 - rawDistance);
  if (
    distanceToCardinal <=
    JOYSTICK_GEOMETRY.cardinalActiveHalfAngleDeg + ANGLE_EPSILON_DEG
  ) {
    return { zone: "active", direction };
  }

  return { zone: "dead", direction: null };
}

/**
 * Discrete four-way joystick model.
 *
 * The UI uses fixed cardinal touch targets rather than analog knob travel.
 * Dead space never changes the current detent; only entering a direction
 * target can select a new one. The previous vector classifier above remains
 * for compatibility with its existing tests and review probes.
 */
export type JoystickDetent = "center" | Direction;

export interface JoystickDetentTransition {
  detent: JoystickDetent;
  directionEvent: Direction | null;
}

export const JOYSTICK_DETENT_GEOMETRY = {
  directionTargetOffsetRatio: 0.34,
  directionTargetRadiusRatio: 0.11,
  // Second Allen-approved increase: 0.11 -> 0.16 -> same +45.45% again.
  hitTargetRadiusRatio: 0.2327272727272727,
  knobTravelRatio: 0.14,
} as const;

export interface JoystickDetentGeometry {
  size: number;
  directionTargetOffset: number;
  directionTargetRadius: number;
  hitTargetRadius: number;
  knobTravel: number;
}

function assertJoystickSize(size: number): void {
  if (!Number.isFinite(size) || size <= 0) {
    throw new RangeError("Joystick size must be a positive finite number");
  }
}

export function getJoystickDetentGeometry(
  size: number,
): JoystickDetentGeometry {
  assertJoystickSize(size);
  return {
    size,
    directionTargetOffset: size * JOYSTICK_DETENT_GEOMETRY.directionTargetOffsetRatio,
    directionTargetRadius: size * JOYSTICK_DETENT_GEOMETRY.directionTargetRadiusRatio,
    hitTargetRadius: size * JOYSTICK_DETENT_GEOMETRY.hitTargetRadiusRatio,
    knobTravel: size * JOYSTICK_DETENT_GEOMETRY.knobTravelRatio,
  };
}

function classifyJoystickTargets(
  locationX: number,
  locationY: number,
  size: number,
  targetRadiusRatio: number,
): Direction | null {
  if (!Number.isFinite(locationX) || !Number.isFinite(locationY)) {
    throw new RangeError("Joystick touch coordinates must be finite");
  }
  assertJoystickSize(size);

  // Normalize before doing geometry: subnormal sizes must not collapse target
  // offsets/radii into one another, and huge sizes must not overflow distances.
  const normalizedX = locationX / size;
  const normalizedY = locationY / size;
  if (!Number.isFinite(normalizedX) || !Number.isFinite(normalizedY)) {
    return null;
  }
  const center = 0.5;
  const offset = JOYSTICK_DETENT_GEOMETRY.directionTargetOffsetRatio;
  const tolerance = Number.EPSILON * 8;
  const targets: ReadonlyArray<readonly [Direction, number, number]> = [
    ["right", center + offset, center],
    ["down", center, center + offset],
    ["left", center - offset, center],
    ["up", center, center - offset],
  ];

  let match: Direction | null = null;
  let matchDistance = Number.POSITIVE_INFINITY;
  for (const [direction, x, y] of targets) {
    const distance = Math.hypot(normalizedX - x, normalizedY - y);
    if (
      distance <= targetRadiusRatio + tolerance &&
      distance < matchDistance
    ) {
      match = direction;
      matchDistance = distance;
    }
  }
  return match;
}

/** Legacy visual-target classifier retained for compatibility with existing probes. */
export function classifyJoystickTouch(
  locationX: number,
  locationY: number,
  size: number,
): Direction | null {
  return classifyJoystickTargets(
    locationX,
    locationY,
    size,
    JOYSTICK_DETENT_GEOMETRY.directionTargetRadiusRatio,
  );
}

/** Actual UI hit test: enlarged invisible targets, unchanged visible buttons. */
export function classifyJoystickHit(
  locationX: number,
  locationY: number,
  size: number,
): Direction | null {
  return classifyJoystickTargets(
    locationX,
    locationY,
    size,
    JOYSTICK_DETENT_GEOMETRY.hitTargetRadiusRatio,
  );
}

/**
 * Advance the visual detent without emitting duplicate direction events.
 * Null touches are dead space and preserve the current detent.
 */
export function transitionJoystickDetent(
  current: JoystickDetent,
  touchedDirection: Direction | null,
): JoystickDetentTransition {
  if (current !== "center" && !CARDINALS.includes(current)) {
    throw new RangeError("Invalid current joystick detent");
  }
  if (touchedDirection !== null && !CARDINALS.includes(touchedDirection)) {
    throw new RangeError("Invalid touched joystick direction");
  }

  if (touchedDirection === null || current === touchedDirection) {
    return { detent: current, directionEvent: null };
  }
  return { detent: touchedDirection, directionEvent: touchedDirection };
}

/** Fixed knob offset for a detent; touch distance never affects this value. */
export function getJoystickKnobOffset(
  detent: JoystickDetent,
  size: number,
): { x: number; y: number } {
  const travel = getJoystickDetentGeometry(size).knobTravel;
  switch (detent) {
    case "center":
      return { x: 0, y: 0 };
    case "right":
      return { x: travel, y: 0 };
    case "down":
      return { x: 0, y: travel };
    case "left":
      return { x: -travel, y: 0 };
    case "up":
      return { x: 0, y: -travel };
    default:
      throw new RangeError("Invalid joystick detent");
  }
}
