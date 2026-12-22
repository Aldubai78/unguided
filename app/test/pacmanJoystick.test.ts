import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickTouch,
  classifyJoystickHit,
  classifyJoystickVector,
  getJoystickDetentGeometry,
  getJoystickKnobOffset,
  JOYSTICK_DETENT_GEOMETRY,
  JOYSTICK_GEOMETRY,
  transitionJoystickDetent,
} from "../src/pacman/joystick.ts";
import type { Direction } from "../src/pacman/types.ts";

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

const DETENT_SIZE = 200;

function detentTargetPoint(direction: Direction, size = DETENT_SIZE) {
  const geometry = getJoystickDetentGeometry(size);
  const center = size / 2;
  const offset = geometry.directionTargetOffset;
  switch (direction) {
    case "right":
      return { x: center + offset, y: center };
    case "down":
      return { x: center, y: center + offset };
    case "left":
      return { x: center - offset, y: center };
    case "up":
      return { x: center, y: center - offset };
  }
}

test("detent geometry scales fixed target and knob travel ratios", () => {
  assert.equal(JOYSTICK_DETENT_GEOMETRY.directionTargetOffsetRatio, 0.34);
  assert.equal(JOYSTICK_DETENT_GEOMETRY.directionTargetRadiusRatio, 0.11);
  assert.equal(
    JOYSTICK_DETENT_GEOMETRY.hitTargetRadiusRatio,
    0.2327272727272727,
  );
  assert.equal(JOYSTICK_DETENT_GEOMETRY.knobTravelRatio, 0.14);
  const geometry = getJoystickDetentGeometry(DETENT_SIZE);
  assert.ok(Math.abs(geometry.directionTargetOffset - 68) < 1e-9);
  assert.ok(Math.abs(geometry.directionTargetRadius - 22) < 1e-9);
  assert.ok(
    Math.abs(geometry.hitTargetRadius - 46.54545454545454) < 1e-9,
  );
  assert.ok(Math.abs(geometry.knobTravel - 28) < 1e-9);
});

test("four fixed cardinal touch targets are hit at their centers", () => {
  const cases: Direction[] = ["right", "down", "left", "up"];
  for (const direction of cases) {
    const { x, y } = detentTargetPoint(direction);
    assert.equal(classifyJoystickTouch(x, y, DETENT_SIZE), direction);
  }
});

test("center, diagonals, and space outside targets are dead touches", () => {
  for (const [x, y] of [
    [100, 100],
    [150, 150],
    [50, 50],
    [9, 100],
  ]) {
    assert.equal(classifyJoystickTouch(x, y, DETENT_SIZE), null);
  }
});

test("touch target boundary is inclusive without leaking outside", () => {
  const { x, y } = detentTargetPoint("left");
  const radius = getJoystickDetentGeometry(DETENT_SIZE).directionTargetRadius;
  assert.equal(classifyJoystickTouch(x + radius, y, DETENT_SIZE), "left");
  assert.equal(
    classifyJoystickTouch(x + radius + 0.001, y, DETENT_SIZE),
    null,
  );
});

test("enlarged hit targets exceed visual targets without changing visuals", () => {
  const geometry = getJoystickDetentGeometry(DETENT_SIZE);
  const { x, y } = detentTargetPoint("right");
  assert.equal(
    classifyJoystickTouch(x + geometry.directionTargetRadius + 1, y, DETENT_SIZE),
    null,
  );
  assert.equal(
    classifyJoystickHit(x + geometry.directionTargetRadius + 1, y, DETENT_SIZE),
    "right",
  );
  assert.equal(
    classifyJoystickHit(x + geometry.hitTargetRadius, y, DETENT_SIZE),
    "right",
  );
  assert.equal(
    classifyJoystickHit(x + geometry.hitTargetRadius + 0.001, y, DETENT_SIZE),
    null,
  );
});

test("enlarged hit targets preserve dead space and do not overlap", () => {
  const geometry = getJoystickDetentGeometry(DETENT_SIZE);
  assert.ok(geometry.hitTargetRadius < geometry.directionTargetOffset);
  assert.ok(
    2 * geometry.hitTargetRadius <
      Math.SQRT2 * geometry.directionTargetOffset,
  );
  for (const [x, y] of [
    [100, 100],
    [134, 134],
    [50, 50],
    [20, 20],
  ]) {
    assert.equal(classifyJoystickHit(x, y, DETENT_SIZE), null);
  }
  for (const direction of ["right", "down", "left", "up"] as const) {
    const point = detentTargetPoint(direction);
    assert.equal(classifyJoystickHit(point.x, point.y, DETENT_SIZE), direction);
  }
});

test("enlarged hit classifier handles tiny sizes and rejects invalid input", () => {
  for (const size of [Number.MIN_VALUE, 1e-10, 1, DETENT_SIZE, Number.MAX_VALUE / 4]) {
    assert.equal(classifyJoystickHit(size / 2, size / 2, size), null);
  }
  for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => classifyJoystickHit(0, 0, size), RangeError);
  }
  assert.throws(() => classifyJoystickHit(Number.NaN, 0, DETENT_SIZE), RangeError);
  assert.throws(
    () => classifyJoystickHit(0, Number.POSITIVE_INFINITY, DETENT_SIZE),
    RangeError,
  );
});

test("subnormal sizes keep center and diagonal dead space safe", () => {
  for (const size of [4 * Number.MIN_VALUE, 10 * Number.MIN_VALUE]) {
    const center = size / 2;
    const geometry = getJoystickDetentGeometry(size);
    const step = Math.max(Number.MIN_VALUE, geometry.directionTargetOffset / 2);
    assert.equal(classifyJoystickHit(center, center, size), null);
    assert.equal(
      classifyJoystickHit(center + step, center + step, size),
      null,
    );
    assert.equal(classifyJoystickHit(0, Number.MIN_VALUE, size), null);
  }
});

test("detent transitions emit only actual direction changes", () => {
  assert.deepEqual(transitionJoystickDetent("center", "left"), {
    detent: "left",
    directionEvent: "left",
  });
  assert.deepEqual(transitionJoystickDetent("left", "left"), {
    detent: "left",
    directionEvent: null,
  });
  assert.deepEqual(transitionJoystickDetent("left", null), {
    detent: "left",
    directionEvent: null,
  });
  assert.deepEqual(transitionJoystickDetent("left", "up"), {
    detent: "up",
    directionEvent: "up",
  });
  assert.deepEqual(transitionJoystickDetent("center", null), {
    detent: "center",
    directionEvent: null,
  });
});

test("knob offsets are discrete cardinal detents with no analog distance", () => {
  const travel = getJoystickDetentGeometry(DETENT_SIZE).knobTravel;
  assert.deepEqual(getJoystickKnobOffset("center", DETENT_SIZE), { x: 0, y: 0 });
  assert.deepEqual(getJoystickKnobOffset("left", DETENT_SIZE), {
    x: -travel,
    y: 0,
  });
  assert.deepEqual(getJoystickKnobOffset("up", DETENT_SIZE), {
    x: 0,
    y: -travel,
  });
  assert.deepEqual(getJoystickKnobOffset("right", DETENT_SIZE), {
    x: travel,
    y: 0,
  });
  assert.deepEqual(getJoystickKnobOffset("down", DETENT_SIZE), {
    x: 0,
    y: travel,
  });
});

test("invalid detent touches, sizes, and states are rejected", () => {
  assert.throws(
    () => classifyJoystickTouch(Number.NaN, 0, DETENT_SIZE),
    RangeError,
  );
  assert.throws(
    () => classifyJoystickTouch(0, Number.POSITIVE_INFINITY, DETENT_SIZE),
    RangeError,
  );
  for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => getJoystickDetentGeometry(size), RangeError);
  }
  assert.throws(
    () => getJoystickKnobOffset("diagonal" as Direction, DETENT_SIZE),
    RangeError,
  );
  assert.throws(
    () => transitionJoystickDetent("diagonal" as Direction, null),
    RangeError,
  );
  assert.throws(
    () => transitionJoystickDetent("center", "diagonal" as Direction),
    RangeError,
  );
});
