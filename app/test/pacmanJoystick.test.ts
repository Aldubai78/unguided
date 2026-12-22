import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickVector,
  JOYSTICK_GEOMETRY,
} from "../src/pacman/joystick.ts";

const MAX_TRAVEL = 100;

function vectorAtAngle(angleDeg: number, radius = MAX_TRAVEL) {
  const radians = (angleDeg * Math.PI) / 180;
  return {
    dx: Math.cos(radians) * radius,
    dy: Math.sin(radians) * radius,
  };
}

function classifyAtAngle(angleDeg: number) {
  const { dx, dy } = vectorAtAngle(angleDeg);
  return classifyJoystickVector(dx, dy, MAX_TRAVEL);
}

test("approved geometry constants", () => {
  assert.equal(JOYSTICK_GEOMETRY.centerDeadZoneRatio, 0.2);
  assert.equal(JOYSTICK_GEOMETRY.cardinalActiveHalfAngleDeg, 30);
  assert.equal(JOYSTICK_GEOMETRY.diagonalDeadZoneHalfAngleDeg, 15);
});

test("center dead zone is inclusive at 20% of max travel", () => {
  assert.deepEqual(classifyJoystickVector(0, 0, MAX_TRAVEL), {
    zone: "center",
    direction: null,
  });
  assert.deepEqual(classifyJoystickVector(19, 0, MAX_TRAVEL), {
    zone: "center",
    direction: null,
  });
  assert.deepEqual(classifyJoystickVector(20, 0, MAX_TRAVEL), {
    zone: "center",
    direction: null,
  });
  assert.deepEqual(classifyJoystickVector(21, 0, MAX_TRAVEL), {
    zone: "active",
    direction: "right",
  });
});

test("four cardinal directions are active", () => {
  const cases = [
    { dx: 100, dy: 0, direction: "right" },
    { dx: 0, dy: 100, direction: "down" },
    { dx: -100, dy: 0, direction: "left" },
    { dx: 0, dy: -100, direction: "up" },
  ] as const;

  for (const { dx, dy, direction } of cases) {
    assert.deepEqual(classifyJoystickVector(dx, dy, MAX_TRAVEL), {
      zone: "active",
      direction,
    });
  }
});

test("all four diagonal dead zones suppress direction", () => {
  for (const angle of [45, 135, 225, 315]) {
    assert.deepEqual(classifyAtAngle(angle), {
      zone: "dead",
      direction: null,
    });
  }
});

test("active and dead zone boundaries are stable", () => {
  const activeBoundaries = [
    { angle: 30, direction: "right" },
    { angle: 60, direction: "down" },
    { angle: 120, direction: "down" },
    { angle: 150, direction: "left" },
    { angle: 210, direction: "left" },
    { angle: 240, direction: "up" },
    { angle: 300, direction: "up" },
    { angle: 330, direction: "right" },
  ] as const;

  for (const { angle, direction } of activeBoundaries) {
    assert.deepEqual(classifyAtAngle(angle), {
      zone: "active",
      direction,
    });
  }

  for (const angle of [31, 45, 59, 121, 135, 149]) {
    assert.deepEqual(classifyAtAngle(angle), {
      zone: "dead",
      direction: null,
    });
  }
});

test("left to down can travel around the edge through a dead zone", () => {
  assert.equal(classifyAtAngle(180).direction, "left");
  assert.equal(classifyAtAngle(135).direction, null);
  assert.equal(classifyAtAngle(90).direction, "down");
});

test("center threshold scales with max travel and distance beyond it is safe", () => {
  assert.equal(classifyJoystickVector(21, 0, 200).zone, "center");
  assert.deepEqual(classifyJoystickVector(200, 0, MAX_TRAVEL), {
    zone: "active",
    direction: "right",
  });
});

test("invalid vectors and travel radii are rejected", () => {
  assert.throws(() => classifyJoystickVector(Number.NaN, 0, MAX_TRAVEL), RangeError);
  assert.throws(() => classifyJoystickVector(0, Number.POSITIVE_INFINITY, MAX_TRAVEL), RangeError);

  for (const maxTravel of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => classifyJoystickVector(1, 0, maxTravel), RangeError);
  }
});
