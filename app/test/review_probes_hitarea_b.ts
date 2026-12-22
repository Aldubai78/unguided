import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifyJoystickHit,
  classifyJoystickTouch,
  getJoystickDetentGeometry,
  transitionJoystickDetent,
} from "../src/pacman/joystick.ts";
import { applyInput, createGame } from "../src/pacman/engine.ts";
import type { Direction } from "../src/pacman/types.ts";

function targetPoint(direction: Direction, size: number) {
  const geometry = getJoystickDetentGeometry(size);
  const center = size / 2;
  switch (direction) {
    case "right":
      return { x: center + geometry.directionTargetOffset, y: center };
    case "down":
      return { x: center, y: center + geometry.directionTargetOffset };
    case "left":
      return { x: center - geometry.directionTargetOffset, y: center };
    case "up":
      return { x: center, y: center - geometry.directionTargetOffset };
  }
}

test("enlarged hit area leaves the visible target classifier unchanged", () => {
  const size = 200;
  const geometry = getJoystickDetentGeometry(size);
  const point = targetPoint("right", size);
  const outsideVisual = point.x + geometry.directionTargetRadius + 1;
  assert.equal(classifyJoystickTouch(outsideVisual, point.y, size), null);
  assert.equal(classifyJoystickHit(outsideVisual, point.y, size), "right");
  for (const direction of ["right", "down", "left", "up"] as const) {
    const target = targetPoint(direction, size);
    assert.equal(classifyJoystickHit(target.x, target.y, size), direction);
  }
});

test("subnormal sizes cannot turn the center into a direction", () => {
  const unit = Number.MIN_VALUE;
  for (const size of [unit, 2 * unit, 3 * unit, 4 * unit, 5 * unit, 8 * unit, 16 * unit]) {
    assert.equal(
      classifyJoystickHit(size / 2, size / 2, size),
      null,
      `center classified as a direction at size ${size}`,
    );
  }
});

test("subnormal boundary points cannot leak into diagonal dead space", () => {
  const unit = Number.MIN_VALUE;
  const size = 4 * unit;
  assert.equal(classifyJoystickHit(0, unit, size), null);
});

test("huge finite sizes retain a dead center", () => {
  for (const size of [Number.MAX_VALUE / 4, Number.MAX_VALUE]) {
    assert.equal(classifyJoystickHit(size / 2, size / 2, size), null);
  }
});

test("dead touches preserve the latest detent without duplicate events", () => {
  assert.deepEqual(transitionJoystickDetent("right", null), {
    detent: "right",
    directionEvent: null,
  });
  assert.deepEqual(transitionJoystickDetent("right", "right"), {
    detent: "right",
    directionEvent: null,
  });
  assert.deepEqual(transitionJoystickDetent("right", "up"), {
    detent: "up",
    directionEvent: "up",
  });
});

test("engine input keeps the newest direction first", () => {
  const state = createGame(1);
  state.phase = "playing";
  applyInput(state, "right");
  applyInput(state, "up");
  assert.equal(state.pacQueuedDir, "up");
  assert.equal(state.pacDirBuffer[0], "up");
});
