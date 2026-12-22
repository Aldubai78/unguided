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
