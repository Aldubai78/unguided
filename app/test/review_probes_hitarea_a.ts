import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickHit,
  classifyJoystickTouch,
  getJoystickDetentGeometry,
  JOYSTICK_DETENT_GEOMETRY,
  transitionJoystickDetent,
} from "../src/pacman/joystick.ts";
import type { Direction } from "../src/pacman/types.ts";

const SIZE = 200;
const CARDINALS = ["right", "down", "left", "up"] as const;

function targetPoint(direction: Direction, size = SIZE) {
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
    default:
      throw new RangeError("Invalid cardinal direction");
  }
}

function diagonalPoint(size: number) {
  const geometry = getJoystickDetentGeometry(size);
  const center = size / 2;
  // Keep the point representable even when the offset is subnormal.
  const step = Math.max(Number.MIN_VALUE, geometry.directionTargetOffset / 2);
  return { x: center + step, y: center + step };
}

test("hit area enlarges without changing the legacy visible target radius", () => {
  const geometry = getJoystickDetentGeometry(SIZE);
  assert.equal(JOYSTICK_DETENT_GEOMETRY.directionTargetRadiusRatio, 0.11);
  assert.equal(
    JOYSTICK_DETENT_GEOMETRY.hitTargetRadiusRatio,
    0.2327272727272727,
  );
  const point = targetPoint("right");
  assert.equal(
    classifyJoystickTouch(
      point.x + geometry.directionTargetRadius + 1,
      point.y,
      SIZE,
    ),
    null,
  );
  assert.equal(
    classifyJoystickHit(
      point.x + geometry.directionTargetRadius + 1,
      point.y,
      SIZE,
    ),
    "right",
  );
  assert.equal(
    classifyJoystickHit(point.x + geometry.hitTargetRadius, point.y, SIZE),
    "right",
  );
  assert.equal(
    classifyJoystickHit(point.x + geometry.hitTargetRadius + 0.001, point.y, SIZE),
    null,
  );
});

test("ordinary and huge finite sizes preserve cardinal-only non-overlapping dead space", () => {
  for (const size of [SIZE, Number.MAX_VALUE / 4, Number.MAX_VALUE]) {
    const geometry = getJoystickDetentGeometry(size);
    const center = size / 2;
    const diagonal = diagonalPoint(size);
    assert.equal(classifyJoystickHit(center, center, size), null);
    assert.equal(classifyJoystickHit(diagonal.x, diagonal.y, size), null);
    assert.ok(
      2 * geometry.hitTargetRadius <
        Math.SQRT2 * geometry.directionTargetOffset,
    );
    for (const direction of CARDINALS) {
      const point = targetPoint(direction, size);
      assert.equal(classifyJoystickHit(point.x, point.y, size), direction);
    }
  }
});

for (const size of [4 * Number.MIN_VALUE, 10 * Number.MIN_VALUE]) {
  test(`tiny finite size ${size} keeps center and diagonal dead space safe`, () => {
    const center = size / 2;
    const diagonal = diagonalPoint(size);
    assert.deepEqual(
      {
        center: classifyJoystickHit(center, center, size),
        diagonal: classifyJoystickHit(diagonal.x, diagonal.y, size),
      },
      { center: null, diagonal: null },
    );
  });
}

test("invalid sizes and coordinates are rejected", () => {
  for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => classifyJoystickHit(0, 0, size), RangeError);
  }
  for (const [x, y] of [
    [Number.NaN, 0],
    [0, Number.NaN],
    [Number.POSITIVE_INFINITY, 0],
    [0, Number.NEGATIVE_INFINITY],
  ]) {
    assert.throws(() => classifyJoystickHit(x, y, SIZE), RangeError);
  }
});

test("dead space retains the detent and the latest cardinal detent wins", () => {
  assert.deepEqual(transitionJoystickDetent("right", null), {
    detent: "right",
    directionEvent: null,
  });
  assert.deepEqual(transitionJoystickDetent("right", "left"), {
    detent: "left",
    directionEvent: "left",
  });
});
